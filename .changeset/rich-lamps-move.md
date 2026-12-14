---
'arui-scripts-docker': patch
---

`worker_processes` в базовом образе приведён к `2`, как в `DEFAULT_NGINX_BASE_CONF`: включение `nginx.baseConf` больше не меняет число воркеров
