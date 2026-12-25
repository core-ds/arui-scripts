import { type MountableModule } from './module-types';

// модуль может быть экспортирован напрямую или через default
export type ModuleExports<Module> =
    | (Module & { default?: Module | null | undefined })
    | { default: Module };

type DefaultOrModule<Module, Default> = Default extends null | undefined ? Module : Default;

// берем default, а при null или undefined используем сам модуль
type UnwrapModule<Module> = Module extends { default?: unknown }
    ? 'default' extends keyof Module
        ? DefaultOrModule<Module, Module['default']>
        : Module
    : Module;

// распознает функцию без ограничений на типы ее аргументов
type Callable = (...args: never[]) => unknown;

// фабрика может быть самой функцией, полем factory или старым полем mount
type FactoryFunction<Module> = Module extends Callable
    ? Module
    : Module extends { factory: infer Factory extends Callable }
    ? Factory
    : Module extends { mount: infer Factory extends Callable }
    ? Factory
    : never;

// У фабрики тоже могут быть mount и unmount. Только у DOM-модуля пропускаем targetNode.
type ModuleArguments<Module> = Module extends MountableModule<never, never>
    ? [Parameters<Module['mount']>[1], Parameters<Module['mount']>[2]]
    : Parameters<FactoryFunction<Module>>;

// тип параметров запуска модуля или фабрики
export type ModuleRunParams<Module> = ModuleArguments<UnwrapModule<Module>>[0];

// тип серверного состояния, которое ожидает модуль или фабрика
export type ModuleServerState<Module> = ModuleArguments<UnwrapModule<Module>>[1];
