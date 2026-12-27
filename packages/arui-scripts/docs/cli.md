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

Команда [`bundle-diff`](commands.md#bundle-diff) формирует `comment.md` для PR и `summary.json` с размерами в байтах. Сравнение со стартовым JavaScript целевой ветки доступно при передаче `--baseline` и наличии данных о чанках.

При production-сборке можно включить [проверку размера начального JS и CSS](settings.md#buildsizebudgets). Лимиты задаются через `buildSizeBudgets`; их превышение завершает сборку с ненулевым кодом.
