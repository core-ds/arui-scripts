# Что такое модули
Модули приложений предназначены для решения простой проблемы - переиспользование фронтового кода между приложениями.

В целом, для того чтобы переиспользовать код у нас есть много разных способов, например:
- копировать код из одного приложения в другое. Быстро, но неудобно и неэффективно.
- выносить код в отдельный пакет и подключать его через npm. Понятный и достаточно удобный вариант,
  но ограничивает нас в скорости изменений. Если мы хотим заменить обновить код в пакете, процесс
  раскатки этого обновления на все приложения может занять много времени.
- Сделать так, чтобы мы могли подключать код из других приложений в свое. При этом мы получаем
  возможность быстро изменить общий код только в одном месте, а все приложения автоматически получат
  обновления.

Модули позволяют реализовать именно последний вариант. Если вы знакомы с концепцией [module federation](https://webpack.js.org/concepts/module-federation/),
то модули приложений - это его реализация в рамках arui-scripts, с дополнительным уровнем абстракции, который, в том числе,
позволяет использовать модули без самого module-federation.

# Как использовать

Предположим у вас есть два приложения, `foo-app` и `bar-app`. Вы хотите предоставлять модуль из `foo-app` и использовать
его в `bar-app`.

## 1. Добавляем конфигурацию в arui-scripts.config.ts (в foo-app)

```ts
// ./arui-scripts.config.ts
import type { PackageSettings } from 'arui-scripts';

const aruiScriptsConfig: PackageSettings = {
    modules: {
        // если хост приложение шарит эти библиотеки, и они совпадают по версии
        shared: {
            'react': '^17.0.0', // так же поддерживаются более сложные версии например { requiredVersion: '^17.0.0', singleton: true }
            'react-dom': '^17.0.0',
        },
        exposes: {
            'SomeModule': './src/modules/some-module/index',
            'AnotherModule': './src/modules/another-module/index',
        }
    }
}

export default aruiScriptsConfig;
```

Эта конфигурация объявляет два модуля, `SomeModule` и `AnotherModule`. Эти модули смогут получать react и react-dom из
подключившего их приложения, если оно содержит конфигурацию для `modules.shared`, и версии библиотек подходят по semver.

## 2. Создаем входную точку модуля (в foo-app)

```tsx
// src/modules/some-module/index
import ReactDOM from 'react-dom';
import type { ModuleMountFunction, ModuleUnmountFunction } from '@alfalab/scripts-modules';

export const mount: ModuleMountFunction = (targetNode, runParams, serverState) => {
    console.log( // Вы можете передать эти переменные в ваши компоненты, подробнее ниже
        runParams, // undefined
        serverState // { baseUrl: "https://example.com/foo-app", hostAppId: "bar-app" } // Эти данные определяются тем, что было передано в загрузчик в приложении-хосте
    );

    ReactDOM.render(
        <div>Hello from module!</div>,
        targetNode,
    );
}

export const unmount: ModuleUnmountFunction = (targetNode) => {
    ReactDOM.unmountComponentAtNode(targetNode);
}
```

Пример для React@18

```tsx
import type { ModuleMountFunction, ModuleUnmountFunction } from '@alfalab/scripts-modules';
import ReactDOM from 'react-dom/client';

let root: ReturnType<typeof ReactDOM.createRoot>

export const mount: ModuleMountFunction = (targetNode, runParams, serverState) => {
    root = ReactDOM.createRoot(targetNode);

    root.render(<App preparedState={serverState} runParams={runParams} />);
}

export const unmount: ModuleUnmountFunction = () => {
    root?.unmount();
}
```

## 3. Подключите модуль в другом приложении (в bar-app)

Если предположить что приложение с модулем уже развернуто по адресу https://examle.com/foo-app
```tsx
import {
    createModuleLoader,
    createModuleFetcher,
    useModuleMounter,
    MountableModule,
} from '@alfalab/scripts-modules';

const loader = createModuleLoader<MountableModule>({
    hostAppId: 'bar-app',
    moduleId: 'test',
    getModuleResources: createModuleFetcher({
        baseUrl: 'https://examle.com/foo-app',
    }),
});

export const MyAwesomeComponent = () => {
    const { loadingState, targetElementRef } = useModuleMounter({ loader });

    return (
        <div>
            {loadingState === 'pending' && <div>pending...</div>}
            {loadingState === 'rejected' && <div>Error</div>}
            <div ref={targetElementRef} /> {/* сюда будет монтироваться модуль */}
        </div>
    );
}
```

На этом этапе вы получите подгружающееся в bar-app модуль.

## 4. (Опционально). Определить shared-библиотеки в приложении потребителе (в bar-app)

```ts
// ./arui-scripts.config.ts
import type { PackageSettings } from 'arui-scripts';

const aruiScriptsConfig: PackageSettings = {
    modules: {
        shared: {
            'react': '^17.0.0',
            'react-dom': '^17.0.0',
        },
    }
}

export default aruiScriptsConfig;
```
Эта конфигурация даст возможность использовать react и react-dom библиотеки из bar-app, не загружая их из foo-app.

## Готово!

Эта минимальная конфигурация, которая нужна для работы с модулями. Далее идет информация об advanced настройках работы с модулями.
Рекомендуется с ней ознакомиться хотя бы верхнеуровнево, для того, чтобы понимать какие возможности есть у модулей.

# Передача параметров в модуль из приложения-потребителя
Зачастую модули должны получать какую-то информацию из приложения потребителя при своей инициализации.

На стороне модуля эти параметры приходят в параметр `runParams` функции mount. Предположим ваш модуль должен получать из
приложения-потребителя тему (`theme`) и ширину (`width`). Тогда входная точка будет выглядеть примерно так:

```tsx
import type { ModuleMountFunction, ModuleUnmountFunction } from '@alfalab/scripts-modules';

type ModuleRunParams = {
    theme: stirng;
    width: number;
};

export const mount: ModuleMountFunction<ModuleRunParams> = (targetNode, runParams) => {
    ReactDOM.render(
        <MyAwesomeComponent theme={runParams.theme} width={runParams.width} />,
        targetNode,
    );
}
// далее unmount как и раньше
```

На стороне потребителя:

```tsx
import { createModuleLoader, MountableModule, useModuleMounter } from '@alfalab/scripts-modules';

// Без генерации контрактов типы нужно описать вручную
// или вынести в общую библиотеку. Автоматическая генерация описана ниже.
type ModuleRunParams = {
    theme: string;
    width: number;
};

type ModuleType = MountableModule<ModuleRunParams>;

const loader = createModuleLoader<ModuleType>(/*...*/);
export const MyAwesomeComponent = () => {
    const { loadingState, targetElementRef } = useModuleMounter({
        loader,
        runParams: { theme: 'blue', width: 300 },
    });

    return (
        <div>
            { loadingState === 'pending' && <div>pending...</div> }
            { loadingState === 'rejected' && <div>Error</div> }
            <div ref={ targetElementRef }/>
        </div>
    );
}
```

:warning: **Внимание!** Модуль не будет обновляться при изменении runParams. Это осознанное решение, вы не должны относится к
параметрам тут с той же легкостью, что и к prop-ам react-компонентов. Очень легко провести параллели между эти двумя
концепциями, но использование runParams специально сделано менее удобным - чем меньше вы их используете, тем реже вы будете
их менять, и тем меньше вероятность привнести обратно несовместимые изменения. Старайтесь передавать в runParams только
примитивы, не пытаться передавать там объекты сущностей (например профиль пользователя).
В целом - минимизируйте их использование.
Если вам важно чтобы модуль перемонтировался каждый раз при изменении runParams - вы можете сделать это самостоятельно, например добавив
key в ваш компонент-обертку вокруг модуля.

## Генерация пакета контрактов

Пакет контрактов позволяет хосту использовать типы микрофронта без ручного копирования.
Микрофронт при сборке создаёт npm-пакет, в котором есть только типы, а хост передаёт их загрузчику модулей.
После этого TypeScript проверяет идентификатор модуля, `runParams` и серверное состояние.

### В микрофронте

Опишите типы параметров в самом модуле. Из них и собирается контракт:

```tsx
// ./src/modules/some-widget/index.tsx
import React from 'react';

import { createReactModule, type ReactModuleProps } from '@alfalab/scripts-modules/react';

type RunParams = {
    clientId: string;
    width: number;
};

const SomeWidget = ({ runParams }: ReactModuleProps<RunParams>) => (
    <div style={{ width: runParams.width }}>Клиент {runParams.clientId}</div>
);

export default createReactModule({ Component: SomeWidget });
```

Подойдут и функции `mount`/`unmount`, и [фабрики](#модули-фабрики), главное указать типы их параметров.

Укажите в конфиге, какие модули экспортировать, и задайте имя npm-пакета с их типами:

```ts
// ./arui-scripts.config.ts
import type { PackageSettings } from 'arui-scripts';

const aruiScriptsConfig: PackageSettings = {
    modules: {
        shared: {},
        exposes: {
            SomeWidget: './src/modules/some-widget/index',
        },
        types: {
            packageName: '@namespace/some-widget-contracts',
        },
    },
};

export default aruiScriptsConfig;
```

`arui-scripts build` создаст пакет в `<buildPath>/module-contracts`. Его главный файл — карта модулей:

```ts
// index.d.ts
export type ModuleContracts = {
    "SomeWidget": typeof import("./declarations/src/modules/some-widget/index.tsx/index.js");
};
```

При стандартном `buildPath` опубликуйте пакет отдельной командой `npm publish ./.build/module-contracts`.

По умолчанию версия берется из `package.json` микрофронта.
Переопределить ее можно через `modules.types.version`. Сборка проверяет формат semver.
Чтобы отключить генерацию, например включенную в пресете, задайте `modules.types: false`.

### Контракты compat-модулей

Хост загружает compat-модуль из `window` по его идентификатору. Экспортируйте через `default` то же значение, которое регистрируете в `window`.

```ts
// ./src/modules/balance/index.ts
const balance = (params: { amount: number }) => params.amount;

Object.assign(window, { Balance: balance });
export default balance;
```

Включите `compatModules.types` и отметьте нужные точки входа. Приложение может использовать только `compatModules`.

```ts
// ./arui-scripts.config.ts
import type { PackageSettings } from 'arui-scripts';

const config: PackageSettings = {
    compatModules: {
        types: { packageName: '@namespace/balance-contracts' },
        exposes: {
            Balance: { entry: './src/modules/balance/index', contract: 'default' },
            Legacy: { entry: './src/modules/legacy/index' },
        },
    },
};

export default config;
```

В этом примере `ModuleContracts['Balance']` описывает саму функцию. Хост вызывает её напрямую. `Legacy` продолжит собираться без контракта.
В стандартной конфигурации используйте для точки входа `.ts` или `.tsx`. Для `.mts` и `.cts` настройте Rspack так, чтобы он собирал исполняемый JavaScript. Если сборщик обрабатывает точку входа как ресурс, генерация завершится ошибкой.
Сборка проверяет наличие и тип `default`. Автор модуля отвечает за то, чтобы экспорт совпадал со значением в `window`. Загрузчик считает модуль недоступным при любом ложном значении, в том числе `false`, `0` и пустой строке.

Если включены обе настройки, укажите в `modules.types` и `compatModules.types` одинаковые имя и версию пакета. В одну карту войдут все `modules.exposes` и выбранные compat-модули. Их идентификаторы должны различаться.
Для compat-модуля с контрактом нельзя использовать ключ манифеста `__metadata__` или имя контейнера, через который приложение предоставляет модули Module Federation. Контейнер и compat-модуль регистрируются в `window`.
Ключи `<moduleId>` и `vendor-<moduleId>` в манифесте должны быть свободны от других модулей и чанков приложения. Например, строковая настройка `clientEntry` занимает ключ `main`. Если уже есть модуль `Balance`, загрузчик ищет `vendor-Balance` в его зависимостях даже без отдельного vendor-чанка. Выберите для нового модуля другой идентификатор.
Чтобы исключить отдельный модуль из пресета, задайте ему `contract: false`. Если выбранных модулей больше нет, отключите генерацию для всей группы через `compatModules.types: false`.

### В хосте

Установите пакет как `devDependency` и добавьте недостающие зависимости из его `peerDependencies`.
Используйте версию контракта, соответствующую развернутому микрофронту.
Передайте `ModuleContracts` в `createTypedModuleLoader`:

```tsx
import React from 'react';

import type { ModuleContracts } from '@namespace/some-widget-contracts';
import { createModuleFetcher, createTypedModuleLoader, useModuleMounter } from '@alfalab/scripts-modules';

const createLoader = createTypedModuleLoader<ModuleContracts>();

const loader = createLoader({
    moduleId: 'SomeWidget',
    hostAppId: 'some-host',
    getModuleResources: createModuleFetcher({ baseUrl: '/some-widget' }),
});

export const SomeWidget = () => {
    const { targetElementRef } = useModuleMounter({
        loader,
        runParams: { clientId: '123', width: 300 },
    });

    return <div ref={targetElementRef} />;
};
```

TypeScript проверит `moduleId` и переданные `runParams`:

```ts
createLoader({ moduleId: 'SomeWidgt', /* ... */ }); // ошибка: такого модуля нет в контракте
useModuleMounter({ loader, runParams: { clientId: '123', width: '300' } }); // ошибка: width — число
```

Весь объект `runParams` можно опустить, это ошибкой не считается.

#### Фабрика

Для модуля-фабрики `useModuleFactory` выводит из контракта и параметры, и результат:

```tsx
// модуль в микрофронте: export const factory = (params: { currency: string }) => ({ rate: 90 });
const loader = createLoader({
    moduleId: 'RateFactory',
    hostAppId: 'some-host',
    getModuleResources: createModuleFetcher({ baseUrl: '/some-widget' }),
});

export const Rate = () => {
    const { module } = useModuleFactory({ loader, runParams: { currency: 'USD' } });

    return <span>{module?.rate.toFixed(2)}</span>; // rate: number
};
```

#### Модуль с серверным состоянием

`getModuleResources` должен возвращать состояние, которое ожидает модуль.
Если модуль описал свой тип состояния, передайте его в `createServerStateModuleFetcher` вторым параметром.
Сам тип берётся из контракта через `ModuleServerState`:

```tsx
// модуль в микрофронте: ReactModuleProps<RunParams, BaseModuleState & { balance: number }>
type WidgetState = ModuleServerState<ModuleContracts['BalanceWidget']>;

const loader = createLoader({
    moduleId: 'BalanceWidget',
    hostAppId: 'some-host',
    // первый параметр — тип loaderParams, если модуль принимает их на сервере
    getModuleResources: createServerStateModuleFetcher<undefined, WidgetState>({
        baseUrl: '/some-widget',
    }),
});
```

Тип состояния в модуле должен расширять `BaseModuleState`, иначе хуки не примут загрузчик.
Ответ сервера во время работы не проверяется, как и в обычном загрузчике.

#### SSR-модуль

`createTypedSsrMounter` принимает только идентификаторы монтируемых модулей и выводит тип `runParams` из контракта:

```tsx
import type { ModuleContracts } from '@namespace/some-widget-contracts';
import { createServerStateModuleFetcher } from '@alfalab/scripts-modules';
import { createTypedSsrMounter } from '@alfalab/scripts-modules/ssr';

const createMounter = createTypedSsrMounter<ModuleContracts>();

const { ModuleComponent } = createMounter({
    moduleId: 'SomeWidget',
    hostAppId: 'some-host',
    getModuleResources: createServerStateModuleFetcher({ baseUrl: '/some-widget' }),
});

export const SomeWidget = () => (
    <ModuleComponent instanceId='some-widget' runParams={{ clientId: '123', width: 300 }} />
);
```

Если `moduleId` может принимать несколько значений, переданные `runParams` должны подходить каждому модулю.

Рабочий пример есть в репозитории: [модуль](../../example-modules/src/modules/contract-demo/index.ts),
[хост](../../example/module-contracts-demo/client.tsx) и [проверка типов](../../example/module-contracts-demo/contract.typecheck.ts).

### Требования и ограничения

Микрофронт:

- Для генерации нужен TypeScript от 5.3 до 6.x. TypeScript 7 не даёт JS Compiler API, и `build` с включённой генерацией на нём завершается ошибкой.
- Точки входа модулей с контрактами должны быть написаны на TypeScript. Project references не поддерживаются.
- В публичных типах используйте оригинальные имена npm-пакетов. Импорты должны разрешаться в те же декларации без специальных условий из конфига микрофронта.
- Реализация модуля может импортировать файлы вне каталога проекта (например, соседний пакет монорепы через `paths`), но публичные типы модуля на них ссылаться не должны.
- Генератор проверяет типы всех файлов из `tsconfig.json`, как и production-сборка.
- `mount` должен возвращать `void` или `Promise<void>`, иначе хуки хоста не примут загрузчик.
- Глобальные типы из пакетов, подключённых только через `types` в `tsconfig.json`, не публикуются. Например, если фабрика возвращает результат `setTimeout`, а в `types` указан `node`, задайте тип результата явно.
- Дополнения npm-типов (`declare module 'lib'`) попадают в пакет, только если дополненный тип использует сам публичный тип. Если он встречается лишь внутри деклараций другого npm-пакета, хост увидит его без дополнения.
- В пакете нет значений, только типы. Поэтому вместо `enum` в `runParams` используйте объединения строк: иначе хосту неоткуда взять значение.
- Каталог `<buildPath>/module-contracts` зарезервирован для пакета типов. Укажите отдельный путь для ресурсов сборки.
- В режиме `clientOnly` nginx раздаёт весь `buildPath`, поэтому файлы пакета будут доступны по адресу `/module-contracts/`.

Хост:

- Нужен TypeScript 5.3 или новее. Более новая версия может потребоваться самим декларациям микрофронта или его зависимостей, поэтому проверяйте пакет той версией, которую использует хост.
- Пакет проверяется с `moduleResolution: bundler`, как в `arui-scripts/tsconfig.json`. Если публичные типы импортируют подпуть пакета без `exports`, например `@alfalab/core-components/button`, хост с `nodenext` такой импорт не найдёт.
- CommonJS-файлы хоста с `moduleResolution: node16` не поддерживаются: используйте `bundler` или `nodenext` (TypeScript 5.8 и новее).

# Возможность управления модулями с сервера
Сами модули используются только на клиентской части приложения. Но, в некоторых случаях, может быть полезно иметь возможность
управлять тем, какой модуль должен быть подключен на странице с сервера, или же иметь модуль, который будет при загрузке
иметь доступ к данным, доступным только на сервере (аналогично тому, как мы передаем серверный стейт в приложения при SSR).

По умолчанию, даже в клиентские модули в mount-функцию будет передан параметр `serverState`, содержащий:
- `baseUrl` - тот адрес, который использовался при загрузке модуля с помощью `createModuleFetcher`. Вы можете использовать
этот адрес например для определения того, где искать API вашего модуля
- `hostAppId` - идентификатор приложения, которое загружает модуль. Может быть полезен если вы хотите менять поведение
модуля в зависимости от того, кто его потребляет.

Так же `arui-scripts` предоставляет возможность создать специальный эндпоинт на вашем сервере, из которого вы сможете управлять
состоянием модуля.

Модули с такой возможностью мы называем _модулями с серверным состоянием_ (_server state_).

Для удобного создания таких эндпоинтов сделаны хелперы в пакете `@alfalab/scripts-server`. Например, для `hapi@20`:

```ts
import { createGetModulesHapi20Plugin } from '@alfalab/scripts-server/build/hapi-20';

const plugin = createGetModulesHapi20Plugin(
    {
        'SomeModule': {
            mountMode: 'default',
            version: '1.0.0',
            getModuleState: async (getResourcesRequest, request) => {
                console.log(getResourcesRequest.moduleId); // "SomeModule"
                console.log(getResourcesRequest.hostAppId); // В зависимости от того, что за приложение запросило модуль
                console.log(getResourcesRequest.params); // параметры запроса за модулем, подробнее ниже
                console.log(request); // Для каждого фреймворка это будет специфичный для него объект запроса
                const answerFromAwesomeService = await getSomethingFromBackend();
                return {
                    baseUrl: '/awesome-app',
                    answerFromAwesomeService, // эти данные попадут в параметр serverState mount-функции модуля
                };
            },
        }
    }
);

server.register(plugin);
```

Для других фреймворков это будет выглядеть аналогично, для `express`
```ts
import { createGetModulesExpress } from '@alfalab/scripts-server/build/express';

const modulesRouter = createGetModulesExpress({/*...*/});

app.use(modulesRouter);
```

Для `hapi@16`:

```ts
import { createGetModulesHapi16Plugin } from '@alfalab/scripts-server/build/hapi16';

const modulesPlugin = createGetModulesHapi16Plugin({/*...*/});

server.register(modulesPlugin);
```

Если вы хотите использовать другой серверный фреймворк, вы можете использовать общий хелпер:

```ts
import { createGetModulesMethod } from '@alfalab/scripts-server';

const getModules = createGetModulesMethod({/*...*/});

// getModules будет иметь следующую сигнатуру:
type ModulesMethod = {
    method: string; // http метод, который нужно использовать для обработки запроса
    path: string; // путь, который нужно использовать для обработки запроса
    handler: (request: GetResourcesRequest) => Promise<GetResourcesResponse>; // обработчик запроса
}

// далее в зависимости от фреймворка вы можете использовать этот метод
// для конфигурации вашего сервера
// вы можете посмотреть примеры реализации тких методов для express, hapi@16 и hapi@20.
```

## Подключение модулей с серверным состоянием в приложении потребителе
Приложение-потребитель должно знать, что модуль имеет серверное состояние, поскольку это требует
небольшого изменения механизма подключения модуля:

```tsx
import {
    createModuleLoader,
    createServerStateModuleFetcher,
    useModuleMounter,
    MountableModule,
} from '@alfalab/scripts-modules';

type RequestParams = { // Опционально, вы можете определить параметры которые попадут на серверную часть модуля, в getResourcesRequest.params
    name: string;
}

const loader = createModuleLoader<MountableModule, RequestParams>({
    hostAppId: 'bar-app',
    moduleId: 'test',
    getModuleResources: createServerStateModuleFetcher({ // !!! другой метод подключения
        baseUrl: 'http://localhost:8082',
        headers: { 'X-Auth': 'bla-bla' } // опционально вы можете передать дополнительные заголовки для запроса
    }),
});

export const MyAwesomeComponent = () => {
    const { loadingState, targetElementRef } = useModuleMounter({
        loader,
        loaderParams: { name: 'Ivan' }, // Если модуль не принимает кастомных параметров на сервере - этого можно не делать!
    });

    return (
        <div>
            {loadingState === 'pending' && <div>pending...</div>}
            {loadingState === 'rejected' && <div>Error</div>}
            <div ref={targetElementRef} /> {/* сюда будет монтироваться модуль */}
        </div>
    );
}
```

# Подключение модулей с использованием react.lazy
Для того чтобы подключить модуль используя механизм [suspense](https://react.dev/reference/react/Suspense), библиотека предоставляет функцию-хелпер `createLazyMounter`:

```tsx
import React from 'react';
import { ErrorBoundary } from 'react-error-boundary';

import {
    createLazyMounter,
    createModuleLoader,
    MountableModule,
} from '@alfalab/scripts-modules';

type ModuleRunParams = {
    username: string;
};

const loader = createModuleLoader<MountableModule<ModuleRunParams>>({
    // ...
});
const LazyModule = React.lazy(createLazyMounter({
    loader,
    loaderParams: {}, // опционально
}));

const MyApp = () => (
    <ErrorBoundary fallback={ <div>Ошибка!</div> }>
        <React.Suspense fallback={ <div>Загрузка...</div> }>
            <LazyModule
                username="Unknown" // props определяется по ModuleRunParams
            />
        </React.Suspense>
    </ErrorBoundary>
);
```

У такого способа подключения есть ряд ограничений:
1. Нет поддержки shadow DOM
2. `loaderParams` будет передаваться в модуль только один раз, их изменения не будут приводить к перемонтированию модуля
3. Модуль никогда не будет удаляться из DOM.
4. Менее гибкая обработка ошибок - при подключении через `useModuleMounter` вы легко можете добавить механизм ретраев, с `lazy` - только показать сообщение об ошибке

Использовать такой способ стоит только для "статичных" модулей, которые всегда остаются на странице и при этом не зависят от loaderParams.

# Серверный рендеринг модулей

Если приложение-хост само рендерится на сервере (например через React 18 streaming), оно может
включить HTML модуля в первый ответ сервера. Для этого используется отдельный API
`createSsrMounter` из `@alfalab/scripts-modules/ssr`.

SSR модулей работает по схеме HTML-over-the-wire:

1. сервер хоста вызывает серверный эндпоинт модуля с флагом `ssr`;
2. сервер модуля возвращает обычные ресурсы, серверное состояние и готовый HTML модуля;
3. хост вставляет HTML модуля, инлайнит стили и сериализует payload ресурсов в страницу;
4. клиент читает встроенный payload, не делает повторный запрос за ресурсами и вызывает
   `hydrate` модуля, если он экспортирован.

SSR поддерживается только для монтируемых модулей (`MountableModule`). Абстрактные модули,
модули-фабрики и `useShadowDom: true` остаются client-side сценариями.

## Серверный провайдер

SSR-модули используют кэш ресурсов в рамках одного HTTP-запроса. Поэтому в серверной точке
входа хоста нужно обернуть дерево в `ModuleSsrRequestProvider` из
`@alfalab/scripts-modules/ssr` и передать уникальный `requestId` для каждого запроса:

```tsx
import { ModuleSsrRequestProvider } from '@alfalab/scripts-modules/ssr';

// Внутри обработчика HTTP-запроса хоста:
const requestId = crypto.randomUUID();

renderToPipeableStream(
    <AppHtml>
        <ModuleSsrRequestProvider requestId={requestId}>
            <App />
        </ModuleSsrRequestProvider>
    </AppHtml>,
    // ...
);
```

Генерируйте `requestId` один раз на запрос, а не во время рендера: он должен оставаться
стабильным при повторных попытках рендера Suspense. Идентификаторы разных запросов должны
отличаться, иначе `moduleState` и ресурсы одного пользователя могут попасть в другой запрос.
На клиенте провайдер не нужен: он не создаёт DOM-узлов и не влияет на гидрацию. Если SSR-модуль
отрендерится на сервере без провайдера, `createSsrMounter` выбросит ошибку.

## Подключение SSR-модуля в приложении-потребителе

```tsx
import React from 'react';

import { createServerStateModuleFetcher } from '@alfalab/scripts-modules';
import { createSsrMounter } from '@alfalab/scripts-modules/ssr';

type ModuleRunParams = {
    name: string;
    counter: number;
    onClick?: () => void;
};

type ModuleSsrRunParams = {
    name: string;
    counter: number;
};

const { ModuleComponent } = createSsrMounter<ModuleRunParams, ModuleSsrRunParams>({
    hostAppId: 'bar-app',
    moduleId: 'ServerStateModule',
    getModuleResources: createServerStateModuleFetcher({
        baseUrl: 'https://example.com/foo-app',
    }),
});

export const MyAwesomeComponent = () => {
    const ssrRunParams = { name: 'Ivan', counter: 1 };

    return (
        <React.Suspense fallback={<div>pending...</div>}>
            <ModuleComponent
                instanceId='server-state-main'
                ssrRunParams={ssrRunParams}
                runParams={{
                    ...ssrRunParams,
                    onClick: () => console.log('client-only callback'),
                }}
            />
        </React.Suspense>
    );
};
```

`ssrRunParams` - это сериализуемое подмножество `runParams`, с которым модуль рендерится на
сервере. В него нельзя класть callback, ref, DOM-ноды и другие клиентские значения. Такие
значения передаются только в `runParams` и становятся доступны при `hydrate`, `mount` или
`update`.

Если один и тот же модуль рендерится на странице несколько раз, задавайте стабильный
`instanceId`, чтобы клиент нашел правильный встроенный payload для каждого инстанса. Он также
должен быть уникальным среди одновременно отрендеренных экземпляров одного модуля. Если не
передать `instanceId`, он вычисляется из `ssrRunParams`; поэтому у нескольких экземпляров с
одинаковыми параметрами обязательно задавайте разные явные идентификаторы.

## Что должен сделать автор SSR-модуля

На сервере модуля нужно добавить `renderToHtml` в описание модуля:

```tsx
import React from 'react';
import { renderToString } from 'react-dom/server';

import { createGetModulesExpress } from '@alfalab/scripts-server/build/express';

import { ServerStateModule } from './modules/server-state-module';

const modulesRouter = createGetModulesExpress({
    ServerStateModule: {
        mountMode: 'default',
        version: '1.0.0',
        getModuleState: async () => ({
            baseUrl: 'https://example.com/foo-app',
            someData: 'server data',
        }),
        renderToHtml: async ({ moduleState, ssrRunParams }) =>
            renderToString(
                <ServerStateModule
                    serverState={moduleState}
                    runParams={(ssrRunParams ?? {}) as Record<string, unknown>}
                />,
            ),
    },
});
```

В клиентском экспорте модуля нужно добавить `hydrate`, а если модуль должен обновляться при
изменении `runParams` без полного перемонтирования - еще и `update`:

```tsx
import React from 'react';
import { createRoot, hydrateRoot } from 'react-dom/client';

import type { ModuleMountFunction, ModuleUnmountFunction } from '@alfalab/scripts-modules';

let root: ReturnType<typeof createRoot>;

export const mount: ModuleMountFunction = (targetNode, runParams, serverState) => {
    root = createRoot(targetNode);
    root.render(<App runParams={runParams} serverState={serverState} />);
};

export const hydrate: ModuleMountFunction = (targetNode, runParams, serverState) => {
    root = hydrateRoot(targetNode, <App runParams={runParams} serverState={serverState} />);
};

export const update: ModuleMountFunction = (targetNode, runParams, serverState) => {
    root.render(<App runParams={runParams} serverState={serverState} />);
};

export const unmount: ModuleUnmountFunction = () => {
    root?.unmount();
};
```

Если модуль вернул HTML, но не экспортирует `hydrate`, клиент очистит серверную разметку и
вызовет обычный `mount`. Это корректный fallback, но пользователь может увидеть мигание.

При клиентской навигации серверной разметки и встроенного payload может не быть. В этом случае
`createSsrMounter` создаст пустой outlet, получит ресурсы обычным `getModuleResources`-запросом
и вызовет `mount`. Таким образом, SSR-модуль остаётся совместимым с client-side переходами.

По умолчанию стили SSR-модуля инлайнятся в HTML хоста как `<style>` рядом с разметкой
модуля, чтобы Suspense-boundary раскрывался сразу с готовыми стилями. Если хосту важнее
меньший HTML и browser cache для CSS, можно передать `stylesMode: 'link'` в
`createSsrMounter`: сервер отдаст `<link rel='stylesheet' type='text/css'>` с SSR-атрибутами,
а клиент переиспользует эти теги и не добавит дубликаты. На React 18 Suspense-boundary может
раскрыться до окончания загрузки CSS, поэтому `inline` остается значением по умолчанию.

Подробное описание API, матрица поведения гидрации и дополнительные ограничения описаны в
README пакета `@alfalab/scripts-modules`.

# Изоляция стилей
Если ваши приложения активно используют глобальные стили (то есть не с css-modules или css-in-js), вы вполне
можете столкнуться с проблемой конфликтов стилей между модулями и приложением-потребителем.

Для решения конфликтов стилей вы можете попробовать перевести проект на css-modules, но это может быть довольно
трудоемкой задачей, особенно если у вас уже есть большая кодовая база.

arui-scripts предоставляет два решения для этой проблемы:
- _css-prefix_
- использование shadow dom

## css-prefix

Суть метода заключается в том, что ко всем стилям модуля будет добавляться префикс, который позволит изолировать
стили модуля от стилей приложения-потребителя.

:warning: **Внимание!** - изоляция стилей работает только в одном направлении - стили модуля не будут применены к элементам
хост-приложения. Но стили хост-приложения могут быть применены к элементам модуля.

Для того чтобы использовать этот метод, вы можете:

1. Использовать compat модули. В этом случае css-префикс будет добавляться автоматически. По умолчанию префикс будет иметь вид `.module-${moduleId}`. Вы можете его изменить через настройки:

```ts
// ./arui-scripts.config.ts
const aruiScriptsConfig: PackageSettings = {
    compatModules: {
        exposes: {
            'SomeModule': {
                entry: './src/modules/some-module/index',
                // префикс по умолчанию будет `.module-SomeModule`
            },
            'OtherModule': {
                entry: './src/modules/other-module/index',
                cssPrefix: '#my-prefix' // любой валидный css селектор
            },
            'WithoutPrefix': {
                entry: './src/modules/other-module/index',
                cssPrefix: false, // префикс использоваться не будет
            }
        }
    }
}

export default aruiScriptsConfig;
```

2. Использовать настройку cssPrefix для обычных модулей. **Внимание!** При использовании этой настройки по умолчанию css префикс добавится ко всем стилям приложения!

```ts
// ./arui-scripts.config.ts module federation
import type { PackageSettings } from 'arui-scripts';

const aruiScriptsConfig: PackageSettings = {
    modules: {
        exposes: {
            'Module': './src/modules/module/index',
        },
        options: {
            cssPrefix: '.my-module'
        }
    }
}

export default aruiScriptsConfig;
```

Если вы хотите, чтобы префикс применился только к модулям и не менял стили всей остальной сборки - вы можете использовать настройку `modules.options.useSeparateBuild`:

```ts
// ./arui-scripts.config.ts module federation
import type { PackageSettings } from 'arui-scripts';

const aruiScriptsConfig: PackageSettings = {
    modules: {
        exposes: {
            'Module': './src/modules/module/index',
        },
        shared: {
            react: {
                version: '^18.0.0',
                eager: true,
            },
        },
        options: {
            cssPrefix: '.my-module',
            useSeparateBuild: true, // для WMF будет создана отдельная сборка и css префиксы применятся только для нее. Основное приложение затронуто не будет
            separateBuildShared: {  // опционально вы можете создать отдельную конфигурацию shared модулей, например если основное приложение должно подключать библиотеку в eager режиме, а модуль должен подключать ее без eager
                react: {
                    version: '^18.0.0',
                },
            },
        },
    },
};

export default aruiScriptsConfig;
```

Вам так же потребуется изменить входную точку модуля и добавить ваш css префикс в root элемент вашего модуля:


```tsx
// ./src/modules/some-module/index
import type {
    ModuleMountFunction,
    ModuleUnmountFunction,
    WindowWithMountableModule,
} from '@alfalab/scripts-modules';

const CSS_PREFIX = 'module-SomeModule'; // префикс, который будет добавлен к классам модуля. По умолчанию - module-<moduleId>

// Если ваше react-приложение использует порталы, вам так же надо не забыть добавить префикс к элементу-порталу.
export const mount: ModuleMountFunction = (targetNode, runParams, serverState) => {
    ReactDOM.render(
        <div className={ CSS_PREFIX }>Hello from module!</div>,
        targetNode,
    );
}

export const unmount: ModuleUnmountFunction = (targetNode) => {
    ReactDOM.unmountComponentAtNode(targetNode);
};

// Если вы используете compat модули:
(window as WindowWithMountableModule).SomeModule = { // имя переменной в window должно соответствовать имени модуля в exposes
    mount: mountModule,
    unmount: unmountModule,
};
```

Как видите, изменения в сравнении с обычными модулями минимальны. На стороне потребителя при
этом не меняется ничего - `@alfalab/script-modules` сам поймет как загружать такой модуль и будет подключать его
нужным способом.

<details>
<summary>Писать в window? Вы что, с дуба рухнулись?</summary>
Да, конечно, это может создать определенные проблемы (конфликты имен модулей, определенные ограничения на используемые названия),
но по сути это единственный способ передать код модуля в хост-приложение.

Webpack module federation делает абсолютно то же самое, просто прячет работу с глобальными переменными за собой.
</details>

### Сравнение способов подключения модулей

`default` модули:
- **+++** Простой способ для переиспользования библиотек между модулем и приложением-хостом.
- **+++** Возможность использовать разные версии общих библиотек в разных модулях/хостах (речь про те библиотеки, которые будут шарится).
- **---** Нет возможности использовать модуль в приложении, которое не использует webpack.

Проблема изоляции стилей может быть решена с помощью [shadow dom](#shadow-dom),
или с помощью css modules. Но это накладывает некоторые ограничения либо на поддерживаемые браузеры (shadow dom), либо на существующую кодовую базу (css modules должны использоваться везде).

`compat` модули:
- **+++** Встроенная изоляция стилей. Стили модуля не будут применены к хост-приложению, если только вы не захотите этого.
- **---** Нет возможности использовать разные версии общих библиотек в разных модулях/хостах, если вы хотите их шарить.

*Как понять какой режим использовать?*
Рекомендуется всегда выбирать `default` режим. `compat` режим оставлен для совместимости. На данный момент все фичи `compat` режима реализованы в `default` модулях.

## Shadow dom
[Shadow DOM](https://developer.mozilla.org/en-US/docs/Web/Web_Components/Using_shadow_DOM) - это спецификация, которая позволяет
создавать изолированные DOM-деревья, не влияющие на DOM-дерево родительского элемента.

arui-scripts предоставляет возможность использовать shadow dom для модулей. Для этого вам нужно:

- На стороне модуля - использовать `arui-scripts` старше `15.9.2`.
- На стороне потребителя - указать параметр `useShadowDom` в `useModuleMounter`:

```tsx
import {
    createModuleLoader,
    createModuleFetcher,
    useModuleMounter,
    MountableModule,
} from '@alfalab/scripts-modules';

const loader = createModuleLoader<MountableModule>({
    hostAppId: 'bar-app',
    moduleId: 'test',
    getModuleResources: createModuleFetcher({
        baseUrl: 'https://examle.com/foo-app',
    }),
});

export const MyAwesomeComponent = () => {
    const { loadingState, targetElementRef } = useModuleMounter({
        loader,
        useShadowDom: true, // !!!
    });

    return (
        <div>
            {loadingState === 'pending' && <div>pending...</div>}
            {loadingState === 'rejected' && <div>Error</div>}
            <div ref={targetElementRef} /> {/* сюда будет монтироваться модуль */}
        </div>
    );
}
```

Этот режим работает как для _default_, так и для _compat_ модулей.
Внутри targetElementRef будет создаваться shadowRoot, и модуль и его стили будут монтироваться в него.

## Работа с порталами

В обоих вариантах нужно вспомнить про порталы. Оба метода меняют то, к какой части дом-дерева будут применяться стили. Поскольку порталы по умолчанию зачастую рендрятся в body - стили из модуля не смогут корректно примениться.
Стандартный компонент [portal](https://core-ds.github.io/core-components/master/?path=/docs/portal--docs) из core-components
умеет получать targetNode из провайдера:

```tsx
import { PortalContext } from '@alfalab/core-components/shared';

const CSS_PREFIX = 'module-SomeModule';

export const mount: ModuleMountFunction = (targetNode, runParams, serverState) => {
    ReactDOM.render(
        <div className={ CSS_PREFIX }>
            <PortalContext.Provider value={() => document.querySelector(CSS_PREFIX)}>
                Hello from module!
            </PortalContext.Provider>
        </div>,
        targetNode,
    );
}
```

Если в коде приложения так же используются какие-либо еще варианты обращения к глобальным dom-элементам (head, body, ...) вам так же нужно модифицировать код для корректной работы с css-префиксами или shadowDOM.

# Кеширование модулей

По умолчанию модули будут загружаться каждый раз при использовании. Если ваше приложение будет монтировать/размонтировать модуль несколько раз,
каждый раз загрузка модуля будет выполняться заново.
Это поведение можно изменить, с помощью параметра `resourcesCache` функции `createModuleLoader`.

```tsx
const loader = createModuleLoader({
    resourcesCache: 'single-item', // по умолчанию 'none'
    // другие параметры
});
```

Это включит кеширование модуля. В режиме `'single-item'` в кеше будут храниться ресурсы модуля для последнего значения `loaderParams`, если они переданы.
При повторном монтировании модуля с теми же `loaderParams`, ресурсы будут браться из кеша, а не загружаться заново.
При изменении `loaderParams` ресурсы будут загружаться заново.

Обратите внимание, что кеширование модулей может вызывать проблемы при обновлении приложения, поставляющего модуль.
Если сессии пользователей очень долгие, а обновления модуля происходят часто, то это может привести к тому, что пользователи будут продолжать видеть старую версию модуля.
Так же стоит помнить что кеширование может увеличить потребление памяти вашим приложением. Используйте его с осторожностью и только в случае если вы уверены, что оно действительно необходимо.
Как альтернативу стоит рассмотреть использование кеширования на уровне http протокола, это дает приемлемую скорость работы без рисков утечки памяти и использования "старой" версии ресурсов.

**Внимание!** Использование `resourcesCache: 'single-item'` не будет работать вместе с `useShadowDom` из-за особенностей работы со стилями.

## Кеширование при использовании `createLazyMounter`

Если вы используете `createLazyMounter` - модуль будет загружаться лишь один раз, не зависимо от используемых `loaderParams`.

# Другие типы модулей

Помимо создания монтируемых модулей, есть возможность создавать и другие типы модулей, более подходящие для некоторых вариантов использования.


## Модули-фабрики
Модули-фабрики - это модули, которые поставляют фабрики, которые в свою очередь вызываются в рантайме со стейтом (клиентским или серверным, в зависимости от типа поставляемого модуля).

Такие модули должны экспортировать фабрику:

Для default модулей:

```tsx
import type { FactoryModule } from '@alfalab/scripts-modules';

const factory: FactoryModule = function (runParams, serverState) {
    // serverState - это состояние, которое подготовлено на сервере модуля
    // runParams - это параметры, которые были переданы при запуске модуля клиентом
    // в фабрике можно на основе стейта вернуть готовый модуль
    return {
        serverState,
        doSomething: () => {
            fetch(serverState.baseUrl + '/api/getData')
        }
    };
}

export default factory;
// или export { factory };
```

для compat модулей:
```ts
import type { FactoryModule } from '@alfalab/scripts-modules';

const factory: FactoryModule = function (runParams, serverState) {
    // в фабрике можно на основе стейта вернуть готовый модуль
    return {
        serverState,
        doSomething: () => {
            fetch(serverState.baseUrl + '/api/getData')
        }
    };
}

window.ModuleCompat = factory;
```

Серверный эндпоинт для таких модулей создается абсолютно так же, как и для монтируемых модулей.

### Подключение модулей-фабрик в приложении потребителе

Для подключения модулей-фабрик можно использовать хук `useModuleFactory`:

```tsx
import {
    createModuleLoader,
    createModuleFetcher,
    FactoryModule,
    useModuleFactory,
} from '@alfalab/scripts-modules';

const loader = createModuleLoader<FactoryModule>({
    hostAppId: 'bar-app',
    moduleId: 'test',
    getModuleResources: createModuleFetcher({ // или createServerStateModuleFetcher для модулей с серверным состоянием
        baseUrl: 'https://examle.com/foo-app',
    }),
});

export const MyAwesomeComponent = () => {
    const { loadingState, module } = useModuleFactory({ loader });

    return (
        <div>
            { loadingState === 'pending' && <div>pending...</div> }
            { loadingState === 'rejected' && <div>Error</div> }
            <pre>{ JSON.stringify(module) }</pre> {/* модуль будет содержать то, что вернула фабрика */}
        </div>
    );
}
```

Если вы хотите использовать модуль-фабрику вне реакт-компонента, вы можете использовать другой метод:

```ts
import {
    createModuleLoader,
    createModuleFetcher,
    FactoryModule,
    executeModuleFactory,
} from '@alfalab/scripts-modules';

const loader = createModuleLoader<FactoryModule>(/*...*/);

(async () => {
    const loaderResult = await loader();

    const executionResult = executeModuleFactory(
        result.module,
        result.moduleResources.moduleState,
        {}, // опциональные run-параметры модуля
    );

    console.log(executionResult); // Тут будет то, что возвращает модуль-фабрика
})();
```

## Абстрактные модули

Для совсем сложных кейсов, когда вам нужен полный контроль над всем тем, что делает код из модуля, вы можете использовать
абстрактные модули. Они могут иметь абсолютно любую структуру, экспортировать из себя любые методы и константы.

```tsx
// src/modules/abstract-module/index.ts
export const doSomething = () => {
    console.log('Hello from abstract module!');
};

export const publicConstant = 3.14;

window.AbstractModule = { // для compat модулей
    doSomething,
    publicConstant,
};
```

Для подключения вы можете использовать хук `useModuleLoader`:

```tsx
import {
    createModuleLoader,
    createModuleFetcher,
    useModuleLoader,
} from '@alfalab/scripts-modules';

type CustomModule = {
    doSomething: () => void;
    publicConstant: number;
}

const loader = createModuleLoader<CustomModule>({
    hostAppId: 'bar-app',
    moduleId: 'test',
    getModuleResources: createModuleFetcher({
        baseUrl: 'https://examle.com/foo-app',
    }),
});

export const MyAwesomeComponent = () => {
    const { loadingState, module } = useModuleLoader({ loader });

    return (
        <div>
            { loadingState === 'pending' && <div>pending...</div> }
            { loadingState === 'rejected' && <div>Error</div> }
            <pre>{ JSON.stringify(module) }</pre> {/* модуль будет содержать то, что экспортирует модуль, то есть doSomething и publicConstant */}
        </div>
    );
}
```

# Тестирование модулей
Поскольку в общем случае модули представляют собой простой js код - для тестирования вы можете пользоваться любыми привычными вам инструментами.

Для тестирования модулей в cypress или playwright вы можете создать отдельный эндпоинт в вашем приложении, который будет
подключать модуль в ваше же приложение.


# Документация API

## Конфигурация модулей
Типы, которые используются для конфигурирования модулей в `arui-scripts.config.ts`:

### Modules
```ts
type Modules = {
    name?: string; // имя приложения, которое будет исползоваться как имя module federation контейнера. По-умолчанию будет использовано имя из package.json (оно будет преобразовано в snake-case)
    exposes?: { // модули, которые приложение будет предоставлять
        [moduleId: string]: string; // moduleId - id модуля, value - путь до точки входа модуля
    };
    shared?: (string | SharedObject)[] | SharedObject; // конфигурация shared параметра для ModuleFederationPlugin
    shareScope?: string // скоуп который будет присваиваться модулям в shared если иное имя не будет задано в sharedConfig. Значение по умолчанию - 'default'
    types?: false | { // генерация npm-пакета с типами модулей из exposes. По умолчанию выключена
        packageName: string; // имя npm-пакета
        version?: string; // версия пакета в формате semver. По умолчанию берется из package.json приложения
    };
    options?: { // дополнительные настройки модулей
        cssPrefix?: false | string; // префикс, который будет добавляться ко всем css стилям
        useSeparateBuild?: boolean; // использовать ли отдельную сборку для wmf. Влияет на то, к чему будет применяться cssPrefix. Если false - cssPrefix применится ко всей сборке приложения
        separateBuildShared?: (string | SharedObject)[] | SharedObject; // опциональная конфигурация shared параметра для wmf сборки. Используется только вместе с useSeparateBuild. По умолчанию wmf билд будет использовать общую конфигурацию shared.
    }
};

type SharedObject = {
    [index: string]: string | SharedConfig;
};

type SharedConfig = {
    eager?: boolean; // включить модуль в сборку приложения
    import?: string | false; // путь до модуля, который будет предоставлен в share scope
    packageName?: string; // имя пакета, из которого будет взята версия модуля
    requiredVersion?: string | false; // версия модуля, которая будет использована для проверки версии модуля в share scope
    shareKey?: string; // ключ, по которому будет искаться модуль в share scope
    shareScope?: string; // имя share scope
    singleton?: boolean; // использовать только одну версию модуля в share scope
    strictVersion?: boolean; // использовать только версию модуля, которая указана в requiredVersion
    version?: string | false; // версия модуля, которая будет использована для проверки версии модуля в share scope
}
```

### CompatModules
```ts
type CompatModules = {
    types?: false | { // генерация контрактов для выбранных точек входа, по умолчанию выключена
        packageName: string;
        version?: string; // по умолчанию берётся из package.json приложения
    };
    shared?: { // библиотеки, которые будут доступны compat модулям при подключении в этом приложении
        [libraryName: string]: string; // libraryName - имя библиотеки, которое вы указали в package.json, value - название глобальной переменной, в которой будет доступна библиотека
    };
    exposes?: { // модули, которые приложение будет предоставлять
        [moduleId: string]: CompatModuleConfig;
    };
};

type CompatModuleConfig = {
    entry: string; // путь до точки входа модуля
    contract?: false | 'default'; // включить тип default-экспорта, зарегистрированного в window
    externals?: Record<string, string>; // список библиотек, которые модуль будет пытаться получить из приложения, в которое он будет встроен. Аналогично CompatModules.shared
    cssPrefix?: false | string; // опционально, префикс для css-классов модуля. По-умолчанию будет использовано имя модуля
};
```

## Конфигурация серверной части

### createGetModulesMethod
```ts
type ModulesConfig = {
    [moduleId: string]: {
        mountMode: 'compat' | 'default'; // режим монтирования модуля
        version?: string; // версия модуля, по умолчанию 'unknown'
        getModuleState: GetModuleStateMethod; // метод, который будет вызван для получения состояния модуля
    };
};

type GetModuleStateMethod = (
    getResourcesRequest: GetResourcesRequest,
) => Promise<any>;

type GetResourcesRequest<GetResourcesParams = void> = {
    moduleId: string; // id загружаемого модуля
    hostAppId: string; // id приложения-хоста
    params: GetResourcesParams; // параметры, которые передаются в функцию получения ресурсов модуля
};
```

# Контекст готовности и ошибок модуля

`mount`, `hydrate` и `update` получают опциональный четвёртый аргумент
`ModuleLifecycleContext` с `signal`, `reportReady()` и `reportError(error)`.
Старые модули продолжают работать без изменений. Чтобы хост ожидал явную готовность,
добавьте к экспорту модуля `readiness: 'explicit'` и вызывайте
`context?.reportReady()` после инициализации приложения. Контекст может отсутствовать
при запуске в старом хосте. Без `readiness` готовность определяется завершением
`mount` / `hydrate`, включая возвращённый Promise.

На хосте доступны `onReady`, `onError({ error, stage })` и `readyTimeoutMs`:
в параметрах `useModuleMounter`, в настройках фабрики `createLazyMounter` или в props
`ModuleComponent` от `createSsrMounter`. Таймаут по умолчанию отключён и применяется
только к явной готовности. `reportError` сообщает фатальную ошибку экземпляра,
останавливает его обновления и запускает cleanup. Внутренний Error Boundary React-модуля
может передавать ошибки в этот callback; внешний Boundary хоста не видит другой root.

[Подробный контракт, примеры и правила очистки](../../arui-scripts-modules/README.md#готовность-и-ошибки-экземпляра-модуля).


# Готовый адаптер React-модуля

Ручные `mount`, `hydrate`, `update`, `unmount` можно заменить на
`createReactModule` из `@alfalab/scripts-modules/react`:

```tsx
import { createReactModule } from '@alfalab/scripts-modules/react';
import { App } from './app';

export default createReactModule({ Component: App });
```

App получает props `{ runParams, serverState }`. Хелпер создаёт отдельный root для
каждого контейнера, сохраняет состояние при update, гидрирует серверный HTML и
сообщает ошибки через внутренний Error Boundary. Нужны React и ReactDOM 18+.

По умолчанию готовность наступает после первого commit, в том числе с Suspense
fallback. Для ожидания данных задайте `readiness: 'explicit'` и вызовите в App
`useModuleReady(data.status === 'success')`. Готовность отправляется один раз после
commit с истинным условием. На сервере можно рендерить обычный App без обёрток хелпера.

[Подробные примеры и контракт](../../arui-scripts-modules/README.md#react-хелпер-модуля).
