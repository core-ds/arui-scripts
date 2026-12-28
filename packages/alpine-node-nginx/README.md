alpine-node-nginx
===

В этом пакете хранится базовый образ, используемый для проектов на arui-scripts.

Образ поставляется в двух вариантах: с облегченной конфигурацией nginx (slim версия) и с полным набором модулей.

В образ включен nodejs и nginx с простейшей базовой конфигурацией.

Сборка и публикация образа осуществляется с помощью github-actions при каждом пуше в мастер.
Собираются сразу несколько версий контейнера, с разными версиями nodejs внутри.

**Важно**: `latest` более не обновляется! Указывайте конкретную версию образа в настройках проекта.

### Список доступных версий образа:

- 22.24.0, 22.24.0-slim
- 24.24.0, 24.24.0-slim
- 26.15.1, 26.15.1-slim

- nginx-1.31.11-slim

Наиболее актуальный список тегов можно найти на [dockerhub](https://hub.docker.com/r/alfabankui/arui-scripts/tags).

### Автоматическое обновление Node.js

Workflow [Update Node.js versions](../../.github/workflows/update-node-versions.yml) ежедневно
в 06:00 по Москве проверяет [официальный список релизов Node.js](https://nodejs.org/dist/index.json).
При наличии обновлений он создает или обновляет один PR с версиями и связанными файлами.
Если все версии актуальны, workflow закрывает открытый PR автоматизации.

Обновляются только стабильные minor и patch-версии уже используемых веток Node.js.

### Проверка безопасности образов

Перед публикацией каждый собранный Docker образ сканируется локально с помощью Trivy.
Проверяются зависимости ОС и библиотек приложения, в том числе пакеты, поставляемые вместе с npm.
Для всех образов, включая проверку рантайма Node.js, уязвимости уровня `HIGH` вызывают предупреждение в GitHub Actions.
Уязвимости уровня `CRITICAL` и ошибки проверок блокируют публикацию соответствующего образа.
Отчет Trivy, SBOM в формате CycloneDX и ID образа доступны в артефакте `image-security-<tag>` в GitHub Actions.
Для образов Node.js артефакт также содержит `node-runtime-report.txt` с результатом проверки версии самого рантайма.
Подробнее о проверках см. в [документации CI](../../docs/security-ci.md).

### Автоматическое обновление NGINX

[Update NGINX version](../../.github/workflows/update-nginx-version.yml) ежедневно в 06:00 по Москве
проверяет [mainline-версию NGINX](https://nginx.org/en/download.html). Если вышла новая версия,
workflow создает или обновляет PR. Когда версия в `master` актуальна, PR закрывается.
Для ручной проверки используйте `dry-run`.

### Отличия slim версии от полной
В slim версии отсутствуют многочисленные модули nginx, которые обычно не нужны в проектах. Например:

- `ssl_module`, модуль для работы с https
- `image_filter_module`, модуль для обработки изображений
- `addition_module`, `sub_module` - модули для пост-обработки ответа

Полный список различий можно узнать сравнив [Dockerfile-slim](Dockerfile-slim) и [Dockerfile](Dockerfile).

Отказ от этих модулей позволяет так же убрать из образа лишние зависимости (openssl, libxslt, geoip), что уменьшает его размер и избавляет от
необходимости обновлять эти зависимости из-за уязвимостей.

### Образ без nodejs

`Dockerfile-nginx-slim` - аналогичный образу `Dockerfile-slim`, но без nodejs.
Подходит для проектов в режиме `clientOnly`, [пример подключения](../arui-scripts/docs/client-only.md#базовый-образ-без-nodejs).

### Локальная сборка контейнера
Если вы хотите собрать локально, выполните

```sh
docker build --build-arg NODE_VERSION=24.24.0 --build-arg ALPINE_VERSION=3.25 -t alfabankui/arui-scripts:test .
```
Или для slim версии:
```sh
docker build --build-arg NODE_VERSION=24.24.0 --build-arg ALPINE_VERSION=3.25 -t alfabankui/arui-scripts:test -f Dockerfile-slim .
```

### Локальная сборка на arm-процессорах
Если у вас ноутбук на M1 - по умолчанию docker build будет собирать контейнер именно под arm архитектуру, и запустить
его на наших серверах будет невозможно. Поэтому собирать нужно немного иначе:

```sh
docker buildx build --platform linux/amd64 --build-arg NODE_VERSION=24.24.0 --build-arg ALPINE_VERSION=3.25 -t alfabankui/arui-scripts:test -f Dockerfile-slim --load .
```
