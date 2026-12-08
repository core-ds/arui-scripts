Настройка arui-scripts
===

`arui-scripts` - гибкий инструмент, и зачастую вам необходимо настроить его под свои нужды.

Для этого предусмотрено несколько механизмов:

1. [Пресеты](presets.md)
2. Настройки в `package.json` (см. раздел [настройка через package.json](#настройка-через-packagejson))
3. [Конфигурационный файл](#Конфигурационный-файл)
4. [Переменные окружения](#переменные-окружения)

Если вы задаете одну и ту же настройку в разных местах, то она будет применена именно в том порядке, в котором они перечислены выше.

Предпочтительным способом настройки является использование конфигурационного файла.

## Механизмы настройки

### Настройка через package.json
Пример настройки через package.json:
```json
{
    "aruiScripts": {
        "clientEntry": {
            "mobile": "./src/mobile",
            "desktop": "./src/desktop"
        }
    }
}
```

### Конфигурационный файл - arui-scripts.config (js | ts)
Пример конфигурационного файла:

```ts
import { PackageSettings } from 'arui-scripts';

const settings: PackageSettings = {
    clientEntry: {
        mobile: './src/mobile',
        desktop: './src/desktop',
    },
};

export default settings;

```

### Переменные окружения
Использование переменных окружения для настройки может быть полезным для отладки или использования в специфических сценариях на CI.

Пример настройки через переменные окружения:
```bash
ARUI_SCRIPTS_CONFIG="{\"clientEntry\":{\"mobile\":\"./src/mobile\",\"desktop\":\"./src/desktop\"}}" yarn start
```

## Список настроек

### Общие настройки
#### clientServerPort
Порт WebpackDevServer и nginx итогового контейнера. По умолчанию `8080`.

#### serverPort
Порт нодового сервера. Нужен для правильного проксирования запросов от дев сервера и nginx. По умолчанию `3000`.

#### debug
Режим отладки, в котором не выполняются некоторые нежелательные операции и выводится больше сообщений об ошибках, по умолчанию `false`.

#### devSourceMaps
Какой вид source-map использовать в режиме разработки. По умолчанию `inline-cheap-source-map`. Эта настройка может сильно влиять на время сборки.
Подробнее можно почитать [здесь](https://webpack.js.org/configuration/devtool/).

:warning: **Внимание**. При использовании любых source-map на основании eval webpack-dev-server будет
модифицировать заголовок `Content-Security-Policy` (при наличии) и добавлять в разрешенные источники для `script-src` `unsafe-eval`.

Это необходимо для того, чтобы код вообще запускался в браузере. Это не влияет на реальную безопасность приложения,
так как используется ТОЛЬКО в дев-режиме. Если по каким-то причинам вас такое поведение не устраивает - вы можете поменять
тип source-map на любой другой, не использующий eval.

#### devServerCors
Включает добавление CORS заголовков в ответы dev-сервера. По умолчанию `false`.

#### useServerHMR
Использовать ли HotModuleReplacement для сервера. По умолчанию `false`.

#### presets
Пресеты, которые будут использоваться для настройки сборки. См. [пресеты](presets.md).

#### proxy
Позволяет настроить проксирование запросов в dev-режиме. По умолчанию `[]`. Так же этот параметр можно задать в `package.json`.

В случае, если ваш фронт должен обращаться к API, отличному от вашего nodejs сервера, в **дев режиме** вы можете настроить проксирование запросов.

Например:

```ts
import { PackageSettings } from 'arui-scripts';

const settings: PackageSettings = {
    proxy: [
        {
            context: '/corp-shared-ui',
            target: 'http://some-other-host',
            headers: {
                host: 'some-other-host',
            },
        },
    ],
};

export default settings;
```

Такая конфигурация будет проксировать запросы к `http://localhost:8080/corp-shared-ui/` на `http://some-other-host/corp-shared-ui`.
Подробнее о конфигурации прокси сервера можно почитать в [документации rspack](https://rspack.dev/guide/features/dev-server#proxy).

:warning: Эта настройка работает только в **дев режиме**.

#### clientOnly
Позволяет отключить сборку сервера, оставив только клиентскую часть. По умолчанию `false`. Подробнее можно прочитать в
[документации client-only режима](./client-only.md).


### Настройки путей

#### buildPath
Папка, в которую будет производиться сборка. По умолчанию `.build`

#### assetsPath
Папка, в которую будут попадать статические файлы. По умолчанию `assets`.

#### additionalBuildPath
Массив путей, которые попадут в архив при использовании [команды archive-build](./commands.md#archive-build). По умолчанию `['config']`.

#### statsOutputFilename
Имя [stats-файла](https://webpack.js.org/api/stats/), которое будет использоваться в [bundle-analyze команде](./commands.md#bundle-analyze). По умолчанию `stats.json`

#### serverEntry
Точка входа для исходников сервера, по умолчанию `./src/server/index`

#### serverOutput
Имя файла для компиляции сервера, по умолчанию `server.js`

#### clientPolyfillsEntry
Точка входа для полифилов. Будет подключаться до основной клиентской точки входа (можно передать одну строку или массив путей или не задавать, тогда отдельный бандл полифилов не добавляется).

По умолчанию ключ не задан: для многих проектов отдельный файл не нужен. Если нужны полифилы при `codeLoader: 'swc'` или Babel с `useBuiltIns: 'entry'`, обычно создают файл с `import 'core-js/stable'` и указывают путь в этом поле (пакет `core-js` должен быть в зависимостях приложения). Пример для новых проектов см. в [README](../README.md).

#### clientEntry
Точка входа для клиентского приложения. По умолчанию `./src/index`.

Этот ключ принимает не только строки, но и любые возможные в [webpack варианты](https://webpack.js.org/concepts/entry-points/).
Например, вы можете создать две отдельных входных точки для мобильной и десктопной версии приложения:

```ts
const settings = {
    clientEntry: {
        mobile: './src/mobile',
        desktop: './src/desktop',
    },
};
```

Ко всем клиентским entryPoint так же будут добавлены `clientPolyfillsEntry` (если задан)
и, в dev режиме, необходимые для hot-module-reload файлы

### Настройки сборки артефактов

Настройки команд `docker-build`, `docker-build:compiled` и `archive-build` задаются в
конфигурации arui-scripts и поддерживают presets и переменные окружения
наравне с остальными настройками. Шаблоны можно менять через [overrides](overrides.md).

#### dockerRegistry
Адрес используемого docker registry, по умолчанию `''`, то есть используется публичный registry

#### baseDockerImage
Имя базового образа, используемого для построения docker образа. По умолчанию `'alfabankui/arui-scripts:latest'`

#### nginxRootPath
Базовый путь, до файлов в контейнере, который будет использоваться в nginx. По умолчанию `'/src'`.

#### nginx

Некоторые настройки для базовой конфигурации `nginx` (`/etc/nginx/nginx.conf`).

```ts
const settings = {
    nginx: {
        workerProcesses: 2,
        workerRlimitNoFile: 20000,
        workerConnections: 19000,
        eventsUse: 'epoll',
        daemon: 'off'
    },
};
```

#### runFromNonRootUser
Сборка образа под пользователем nginx. Нужна для совместимости с k8s, т.к там зачастую запрещен запуск контейнера из под root По умолчанию `true`.

#### removeDevDependenciesDuringDockerBuild
Отключает удаление devDependencies из node_modules при сборке докер образа. Используется когда вам не нужно удалять devDependencies,
т.к. в своём Dockerfile вы не переносите node_modules в докер-контейнер. По умолчанию `true`.

#### deleteNpm
Удаляет npm и связанные с ним библиотеки (`/usr/local/bin/npm`, `/usr/local/bin/npx`,
`/usr/local/lib/node_modules/npm`) из итогового docker-образа, собираемого командами
[docker-build](./commands.md#docker-build) и [docker-build:compiled](./commands.md#docker-buildcompiled).
Полезно для уменьшения поверхности атаки и исключения неиспользуемых пакетов, которые могут
ложно срабатывать в security-сканерах. По умолчанию `false`.

#### archiveName
Имя архива, который будет создан при использовании команды [archive-build](./commands.md#archive-build). По умолчанию `'build.tar'`.

#### dictionaryCompression

Настройки сжатия со словарём. Используется для сжатия ассетов с поддержкой compression dictionary transport.

- `dictionaryCompression.dictionaryPath` - массив строк с путями до предыдущих версий ассетов или словарей, с помощью которых будет сжат бандл приложения.
- `dictionaryCompression.enablePreviousVersionHeaders` - включает автоматическую простановку заголовков `Use-As-Dictionary` для использования ресурсов приложения как словарей. Можно включать только при использовании последних версий базовых докер-образов.

Если `dictionaryPath` содержит путь до единичного файла - этот файл будет использован как словарь для сжатия всех ассетов приложения.
Сам словарь так же будет добавлен в сборку и сжат с помощью brotli.

Если `dictionaryPath` содержит путь до папки - эта папка будет рассматриваться как папка с предыдущей версией приложения. Файлы из текущей сборки будут сжиматься с помощью совпадающих файлов предыдущей версии.

Подробнее об этой фиче можно почитать в [отдельном документе](./compression-dictionary).

### Модификация сборки
#### keepPropTypes
Позволяет отключить удаление `prop-types` из бандла. По умолчанию `false`.

Так как в production режими proptypes не проверяются, их имеет смысл удалить из production сборки.

Сами объявления proptypes удаляются с помощью [babel-plugin-transform-react-remove-prop-types](https://www.npmjs.com/package/babel-plugin-transform-react-remove-prop-types).
Но импорты пакетов `prop-types` при этом не удаляются. Чтобы это реализовать, используется `webpack.NormalModuleReplacementPlugin`.
С помощью него заменяются на пустышку пакеты, попадающие под маску:

- `/^react-style-proptype$/`
- `/^thrift-services\/proptypes/`

#### codeLoader
Позволяет выбрать какой инструмент использовать для обработки js и ts кода приложения. По умолчанию `swc`.

Возможные значения:
- `babel` - для всего кода будет использоваться `babel-loader`;
- `tsc` (**deprecated**, только TypeScript <7) - для ts кода будет использоваться `ts-loader`, для всего остального - `babel-loader`;
- `swc` - для всего кода будет использоваться `swc-loader`.

`swc` является предпочтительным режимом, дефолты не меняются для сохранения обратной совместимости.
Использование swc позволяет значительно ускорить сборку (до 2 раз на больших проектах), но не будет создавать полностью идентичный с babel код.
Итоговый бандл может получиться немного больше, чем при использовании babel, но разница полностью компенсируется при использовании сжатия.

#### experimentalReactCompiler
Позволяет включить [react-compiler](https://react.dev/learn/react-compiler/introduction) в вашем проекте. **Внимание!** Этот режим находится в статусе эксперимента и использовать его в продакшене на данный момент не рекомендуется!

Включение этой опции на данный момент поддерживается только вместе с `codeLoader=swc`.

Возможные значения:
- `disabled` - дефолт, react-compiler выключен
- `ReactCompilerOptions` - [конфигурация](https://react.dev/reference/react-compiler/configuration) компилятора.

При использовании с react < 19 вам необходимо добавить в зависимости вашего проекта `react-compiler-runtime` и использовать настройку `target`, например:
```ts
const packageSettings = {
    // ...
    experimentalReactCompiler: {
        target: '18', // или '17'
    },
};
```

#### installServerSourceMaps
Добавлять ли в серверную сборку пакет source-map-support. По умолчанию `false`.

#### jestCodeTransformer
Позволяет выбрать какой инструмент использовать для обработки js и ts кода приложения при запуске тестов. По умолчанию `swc`.

Возможные значения:
- `babel` - для всего кода будет использоваться `babel-jest`;
- `tsc` (**deprecated**, только TypeScript <7) - для ts кода будет использоваться `ts-jest`, для всего остального - `babel-jest`;
- `swc` - для всего кода будет использоваться `@swc/jest`.
  Swc более строго следует спецификациям и [не дает возможности](https://github.com/swc-project/swc/issues/5059) делать `spyOn` для экспортов из esm модулей.

#### jestTransformNodeModules
Список пакетов из `node_modules`, которые нужно прогонять через трансформер при запуске тестов. По умолчанию `[]`.

```js
module.exports = {
    jestTransformNodeModules: ['uuid', '@scope/some-package'],
};
```

Нужно для пакетов, которые публикуются только в формате ESM (`"type": "module"` без CommonJS сборки).
По умолчанию jest не трансформирует ничего внутри `node_modules`, а его рантайм — CommonJS: он оборачивает
файл в `function(module, exports, require, ...)` и выполняет его, поэтому на ESM-коде падает с
`SyntaxError: Unexpected token 'export'`. Собственный `require(esm)` из Node тут не помогает — jest его не использует,
а нативный ESM-режим самого jest до сих пор требует запуска ноды с `--experimental-vm-modules`.

Настройка добавляет перечисленные пакеты в исключения `transformIgnorePatterns`, так что их код будет обработан
тем же трансформером, который выбран в [jestCodeTransformer](#jestcodetransformer). Вложенные установки
(`node_modules/foo/node_modules/uuid`) тоже учитываются.

Если нужно что-то более тонкое, `transformIgnorePatterns` по-прежнему можно задать напрямую — через ключ `jest`
в `package.json` или через `jest.config.js`, настройки приложения имеют приоритет над пресетом.

#### collectCoverage
Добавлять ли инструменты для сборки coverage при сборке. По умолчанию определяется по env переменным - будет выставлено в `true` если `NODE_ENV = 'cypress'` или `USE_ISTANBUL = 'enabled'`.
Сбор coverage не будет работать при использовании `codeLoader=tsc`.

#### disableDevRspackTypecheck
Выключает проверку типов rspack во время разработки. По умолчанию `true`.
Вместо этого будет запускаться отдельный процесс `tsc`, который будет выдавать сообщения об ошибках в типах только в консоль.

#### nodeExternals
Настройки для `webpack-node-externals`, см. [документацию](https://www.npmjs.com/package/webpack-node-externals). По умолчанию `{ modulesFromFile: true }`.

`allowlist` настраивается через систему [оверайдов](overrides.md), свойство `serverExternalsExemptions`

#### buildSizeBudgets

Позволяет заметить рост начального JS и CSS при production сборке.
По умолчанию проверка выключена. Чтобы включить ее, задайте лимиты в байтах в `arui-scripts.config.ts`:

```ts
import type { PackageSettings } from 'arui-scripts';

const settings: PackageSettings = {
    buildSizeBudgets: {
        js: { raw: 1_536_000, gzip: 409_600 },
        css: { gzip: 51_200 },
    },
};

export default settings;
```

Здесь лимит JS — 1500 КиБ без сжатия и 400 КиБ gzip, CSS — 50 КиБ gzip.
Можно задать только нужные значения. Числа должны быть целыми и неотрицательными.

`raw` — суммарный размер файлов без сжатия. Для `gzip` берeтся размер готового `.gz` файла, если сжатие включено и файл был собран; иначе файл сжимается в памяти с уровнем 9. В обоих случаях размеры файлов складываются. Поэтому при включeнном сжатии лимит gzip совпадает с числом из таблицы `Assets sizes` выше, а без него может отличаться от сжатия на вашем сервере. Gzip вычисляется только при заданном gzip лимите, а общие файлы измеряются один раз на клиентскую сборку.

При превышении после таблицы размеров печатается красный блок `BUILD SIZE BUDGET EXCEEDED` и строки превышения, например:

```text
[buildSizeBudgets] main/main: initial JS (gzip) is 450 KB; limit 400 KB; exceeded by 50 KB.
```

Первые два имени — имя клиентской сборки и еe точки входа. Превышение **завершает сборку с ненулевым кодом**. Если прочитать файл для измерения не удалось, выводится отдельное сообщение и сборка тоже падает. Ошибки в самих настройках лимитов, как и ошибки компиляции, остаются ошибками.

Проверка выполняется после успешной клиентской production сборки.
В `start`, `start:prod` и при упаковке уже готовой сборки через `docker-build:compiled` она не запускается.

### Обработка изображений
#### dataUrlMaxSize
Ресурсы, не превышающие данный размер (в байтах), будут включены в исходники `inline`, иначе вынесены в отдельный файл. По умолчанию `1536`.

#### imageMinimizer
Раздел настроек, связанных с оптимизацией графики.

:warning: **Внимание!** Если вы планируете использовать любые `imagemin`-плагины, кроме `svgo`, необходимо установить их дополнительно. <br/>
Так как после установки плагинам необходим прямой доступ в сеть для скачивания утилит (`cjpeg` и пр.), они указаны в `peerDependencies` `arui-scripts`, чтобы не приводить к ошибкам в закрытых контурах.<br/><br/>

- `imageMinimizer.svg.enabled` - включает/отключает оптимизацию `svg`. По умолчанию `true`.
- `imageMinimizer.gif.enabled` - включает/отключает оптимизацию `gif`. По умолчанию `false`.
- `imageMinimizer.gif.optimizationLevel` - уровень сжатия `gif`. От `1` до `3`. По умолчанию `1`.
- `imageMinimizer.jpg.enabled` - включает/отключает оптимизацию `jpg`. По умолчанию `false`.
- `imageMinimizer.jpg.quality` - качество выходного файла. От `0` до `100`. По умолчанию `75`.
- `imageMinimizer.png.enabled` - включает/отключает оптимизацию `png`. По умолчанию `false`. О структуре формата png и влиянии описанных далее оптимизаций можно прочитать [здесь](https://www.w3.org/TR/PNG-Chunks.html)
- `imageMinimizer.png.optimizationLevel` - уровень сжатия `png`. От `0` до `7`. По умолчанию `3`. [Подробнее](https://github.com/imagemin/imagemin-optipng#optimizationlevel)
- `imageMinimizer.png.bitDepthReduction` - допускает уменьшение глубины цвета изображения. По умолчанию `false`. [Подробнее](https://github.com/imagemin/imagemin-optipng#bitdepthreduction)
- `imageMinimizer.png.colorTypeReduction` - допускает изменение представления изображения (оттенки серого / прозрачность / пр.). По умолчанию `false`. [Подробнее](https://github.com/imagemin/imagemin-optipng#colortypereduction)
- `imageMinimizer.png.paletteReduction` - допускает уменьшение палитры изображения. По умолчанию `false`. [Подробнее](https://github.com/imagemin/imagemin-optipng#palettereduction)
- `imageMinimizer.png.interlaced` - потоковый порядок передачи изображение. По умолчанию этот параметр идентичен значению из входного изображения. [Подробнее](https://github.com/imagemin/imagemin-optipng#interlaced)

### Обработка стилей
#### componentsTheme
Путь к css файлу с темой для [core-components](https://github.com/core-ds/core-components). По умолчанию `null`.

#### keepCssVars
Отключает postcss-custom-properties, css переменные будут оставаться в бандле. По умолчанию `false`.

### Модули

#### modules
Позволяет настроить работу с модулями. По умолчанию `{}`. Подробнее в разделе [модули](modules.md).

#### compatModules
Позволяет настроить работу с `compat` модулями. По умолчанию `{}`. Подробнее в разделе [модули](modules.md).

#### disableModulesSupport
Полностью выключает любые манипуляции с WMF плагином. По умолчанию `false`.
Нужно для проектов, которые хотят реализовывать модули самостоятельно, чтобы избежать конфликтов в конфигурации плагинов.


### typedCssModules

По умолчанию `false`. При включении arui-scripts генерирует точные TypeScript-декларации
для `*.module.css` внутри `src`:

```ts
// arui-scripts.config.ts
export default {
    typedCssModules: true,
};
```

Например, `.button` в `button.module.css` добавляет свойство `button: string` в автоматически
созданный `button.module.css.d.ts`. Обращение к `styles.buton` становится ошибкой TypeScript.
Имена экспортов соответствуют фактическому `css-loader`: учитываются PostCSS, вложенность,
миксины, `composes`, `:export` и `exportLocalsConvention`. Глобальные селекторы не добавляются.
Поддерживаются default, CommonJS и именованные экспорты.

Перед `build`, `start` и `start:prod` выполняется отдельный CSS-проход с эффективными
клиентскими правилами и overrides. Он создает типы до запуска клиентского/серверного
сборщиков и TypeScript, в том числе на чистом checkout. Анализ `bundle-analyze` также
подготавливает типы. В watch-режиме декларации обновляются после обработки CSS.
На старте и при watch-пересборках удаляются декларации с маркером генератора,
если соответствующего CSS-файла больше нет. Рукописные `.d.ts` не удаляются и не
перезаписываются: при конфликте генерация завершается с пояснением.

Добавьте генерируемые файлы в `.gitignore`:

```gitignore
*.module.css.d.ts
```

Общую декларацию `declare module '*.module.css'` можно сохранить для сторонних CSS-модулей.
Для файлов с точной `.d.ts` TypeScript использует сгенерированные свойства. Для отдельного
`tsc --noEmit` на чистом checkout сначала выполните `build` с включенной опцией.

Генерация добавляет CSS-проход к запуску; она не предназначена для ускорения сборки.
Используется текущий `css-loader`; встроенные CSS Modules Rspack и произвольные
заменяющие его loaders этой опцией не поддерживаются. Для нескольких клиентских
конфигураций имена экспортов одного CSS-файла должны совпадать.
