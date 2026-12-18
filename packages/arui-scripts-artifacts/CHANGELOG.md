# @alfalab/arui-scripts-artifacts

## 2.0.1

### Patch Changes

-   [#688](https://github.com/core-ds/arui-scripts/pull/688) [`7f9d41fe`](https://github.com/core-ds/arui-scripts/commit/7f9d41fe6ffba6b4609b6bb9a18c5e72956b6cbb) Thanks [@core-ds-bot](https://github.com/core-ds-bot)! - Обновление базового контейнера до Node.js 26.15.1.

## 2.0.0

### Major Changes

-   [#686](https://github.com/core-ds/arui-scripts/pull/686) [`86e74c84`](https://github.com/core-ds/arui-scripts/commit/86e74c844cb5eddc6ad349db8f0c7813555ed4cb) Thanks [@dmitrbrvsk](https://github.com/dmitrbrvsk)! - Обновлена зависимость tar до 8.0.2 для устранения уязвимостей, включая CVE-2026-140235.
    tar@8.0.0 требует Node.js 22 или выше, поэтому пакет больше не поддерживает Node.js 20.

## 1.1.0

### Minor Changes

-   [#682](https://github.com/core-ds/arui-scripts/pull/682) [`14a3969d`](https://github.com/core-ds/arui-scripts/commit/14a3969dea7f182d02dc4f188fff0803f70fe970) Thanks [@Burzachil](https://github.com/Burzachil)! - `nginx.baseConf.workerProcesses` принимает `'auto'` помимо числа

## 1.0.6

### Patch Changes

-   [#678](https://github.com/core-ds/arui-scripts/pull/678) [`443c74fa`](https://github.com/core-ds/arui-scripts/commit/443c74fa538ec3e0409424f300afda2c397b0ab9) Thanks [@core-ds-bot](https://github.com/core-ds-bot)! - Обновление базового контейнера до Node.js 26.15.0.

## 1.0.5

### Patch Changes

-   [#664](https://github.com/core-ds/arui-scripts/pull/664) [`feededf2`](https://github.com/core-ds/arui-scripts/commit/feededf2f0c54f6bd3ced4cde868bfce841721e3) Thanks [@core-ds-bot](https://github.com/core-ds-bot)! - Обновление базового контейнера до Node.js 26.14.0.

## 1.0.4

### Patch Changes

-   [#656](https://github.com/core-ds/arui-scripts/pull/656) [`3bef7aee`](https://github.com/core-ds/arui-scripts/commit/3bef7aee84d1d85c3f8230d9d2fe5d2d09050a50) Thanks [@dmitrbrvsk](https://github.com/dmitrbrvsk)! - базовый докер образ по умолчанию обновлен до `alfabankui/arui-scripts:26.13.1-slim` (node.js 26 LTS)

## 1.0.3

### Patch Changes

-   [#650](https://github.com/core-ds/arui-scripts/pull/650) [`66a28ac5`](https://github.com/core-ds/arui-scripts/commit/66a28ac53fe92a29b34f579e479f26b0028d6486) Thanks [@heymdall-legal](https://github.com/heymdall-legal)! - Обновление версии базового контейнера

-   [#654](https://github.com/core-ds/arui-scripts/pull/654) [`44bac9b1`](https://github.com/core-ds/arui-scripts/commit/44bac9b132c1661b533b209f8335ac4e16fb1ac2) Thanks [@dmitrbrvsk](https://github.com/dmitrbrvsk)! - обновлены базовые докер образы с исправлениями безопасности Node.js
    https://nodejs.org/en/blog/vulnerability/november-2026-security-releases

## 1.0.2

### Patch Changes

-   [#644](https://github.com/core-ds/arui-scripts/pull/644) [`5bb3dd7d`](https://github.com/core-ds/arui-scripts/commit/5bb3dd7dac0bf120f7cf5aa474b72b04dfeba5c7) Thanks [@heymdall-legal](https://github.com/heymdall-legal)! - **Что изменилось**
    Уточнена документация самостоятельной сборки артефактов: пакет не требует установки
    arui-scripts и использует собственную конфигурацию. Исправлена инструкция добровольного
    перехода с команд arui-scripts: перенос настроек сопровождается переключением на CLI
    arui-scripts-artifacts.

    **Что делать потребителю**
    Никаких действий не требуется: обновлена документация, публичный API и поведение пакета
    не изменились. При переходе с arui-scripts следуйте обновлённой инструкции миграции.

## 1.0.1

### Patch Changes

-   [#639](https://github.com/core-ds/arui-scripts/pull/639) [`9d06c377`](https://github.com/core-ds/arui-scripts/commit/9d06c377de947b415c4e0b5f382a47350db38320) Thanks [@dmitrbrvsk](https://github.com/dmitrbrvsk)! - Обновлен базовый докер образ по умолчанию до `alfabankui/arui-scripts:24.22.1-slim` с исправлениями безопасности Node.js
    https://nodejs.org/en/blog/vulnerability/october-2026-security-releases

## 1.0.0

### Major Changes

-   [#565](https://github.com/core-ds/arui-scripts/pull/565) [`a6c84b42`](https://github.com/core-ds/arui-scripts/commit/a6c84b4246fdeb156da2a0e5980dfba796e2d7d5) Thanks [@sowtame](https://github.com/sowtame)! - Сборка артефактов поставки вынесена в отдельный пакет `@alfalab/arui-scripts-artifacts`.

        Пакет устроен как набор чистых функций и настраивается одним файлом `arui-scripts-artifacts.ts` в
        корне проекта (путь можно задать через `--c`/`--config`). Конфиг может быть на TypeScript, ESM или
        CommonJS и описывает всё: базовый образ, параметры nginx, кастомные шаблоны и свои команды сборки —
        так что кастомные сборочные скрипты в проектах больше не нужны.

        Поддерживаются оба типа артефактов: docker-образ (`docker-build`, `docker-build:compiled`) и
        tar-архив (`archive-build`). Хост-пайплайн (очистка `buildPath` → сборка приложения → удаление
        dev-зависимостей) у них общий.

        `arui-scripts` теперь использует этот пакет вместо собственной копии шаблонов и утилит. Поведение
        команд и все ключи оверрайдов (`Dockerfile`, `DockerfileCompiled`, `nginx`, `nginxConf`, `start.sh`)
        сохранены без изменений — отрендеренные Dockerfile, nginx-конфиги и start.sh совпадают побайтово.

        Попутно починен `archive-build`: он падал с `TypeError: Cannot read properties of undefined

    (reading 'c')`, потому что в `tar@7`нет default-экспорта, а код использовал`import tar from 'tar'`.

        Команды `arui-scripts docker-build`, `docker-build:compiled` и `archive-build` теперь запускают CLI
        `@alfalab/arui-scripts-artifacts` с конфигом, который arui-scripts возит с собой. Благодаря этому
        `arui-scripts-artifacts.ts` в корне проекта работает и через команды arui-scripts: он находится по
        обычным правилам и кладется поверх настроек из конфига arui-scripts. Заводить его по-прежнему не
        обязательно.

        Настройки сборки артефактов в конфиге arui-scripts (`dockerRegistry`, `baseDockerImage`,
        `nginxRootPath`, `nginx`, `runFromNonRootUser`, `removeDevDependenciesDuringDockerBuild`,
        `deleteNpm`, `archiveName`, `additionalBuildPath`) и оверрайды `Dockerfile`, `DockerfileCompiled`, `nginx`,
        `nginxConf`, `start.sh` объявлены устаревшими: они продолжают работать, но команды сборки печатают
        предупреждение со ссылкой на замену, а в следующей мажорной версии будут удалены.

        Настройки в конфиге @alfalab/arui-scripts-artifacts сгруппированы по доменам: `docker`, `nginx`, `archive`, `build`,
        `packageManager`, `localFiles`. Так же разложен и код пакета — по папке на домен.

        Единственное отличие в поведении: `archive-build` теперь подхватывает локальный `start.sh` из корня
        проекта так же, как уже подхватывал `nginx.conf` (раньше игнорировал). Отключается опцией
        `localFiles.allowStartScript: false`.
