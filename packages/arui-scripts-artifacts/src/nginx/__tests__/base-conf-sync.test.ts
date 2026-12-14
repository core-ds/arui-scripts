import fs from 'node:fs';
import path from 'node:path';

import { resolveArtifactsConfig } from '../../config';
import { renderBaseNginxConf } from '../templates/base-nginx.conf.template';

/**
 * `DEFAULT_NGINX_BASE_CONF` и `packages/alpine-node-nginx/nginx.conf` описывают один и тот же
 * http-блок: первый используется, когда потребитель включил `nginx.baseConf`, второй лежит в базовом
 * образе. Перед сборкой образа файл обязан совпадать с шаблоном при дефолтных значениях.
 */
const imageConfPath = path.resolve(__dirname, '../../../../alpine-node-nginx', 'nginx.conf');

describe('base-nginx.conf.template: синхронизация с базовым образом', () => {
    it('дефолтные значения рендерят файл, совпадающий с alpine-node-nginx/nginx.conf', () => {
        const imageConf = fs.readFileSync(imageConfPath, 'utf8');
        const config = resolveArtifactsConfig({ cwd: __dirname, nginx: { baseConf: {} } });

        expect(renderBaseNginxConf(config).trim()).toBe(imageConf.trim());
    });
});
