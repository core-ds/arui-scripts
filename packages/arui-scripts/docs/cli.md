# CLI arui-scripts

`arui-scripts` предоставляет CLI для сборки, запуска и тестирования react-приложений.
После установки пакета команды доступны через `arui-scripts <команда>`

Для генерации нового проекта используйте отдельный пакет
[`create-arui-scripts-app`](../../create-arui-scripts-app/README.md):

```bash
npx create-arui-scripts-app my-app
```

## Глобальные флаги

- `arui-scripts --help` — список всех команд с описаниями.
- `arui-scripts --version` (`-v`) - версия пакета.
- `arui-scripts <команда> --help` - справка по конкретной команде.

## Команды

Полный список и описание — в [docs/commands.md](commands.md):
`start`, `start:prod`, `build`, `docker-build`, `docker-build:compiled`, `test`, `test:vitest`,
`archive-build`, `bundle-analyze`, `bundle-diff`, `ensure-yarn`, `changelog`.

При production-сборке можно включить [проверку размера начального JS и CSS](settings.md#buildsizebudgets). Лимиты задаются через `buildSizeBudgets`; их превышение завершает сборку с ненулевым кодом.

При включении `modules.types` или `compatModules.types` команда `build` готовит [пакет деклараций микрофронта](modules.md#генерация-пакета-контрактов) в `<buildPath>/module-contracts`.
