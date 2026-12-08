import { spawn } from 'child_process';

import fs from 'fs-extra';

import { configs } from '../../configs/app-configs';
import { type generateCssTypes as GenerateCssTypes } from '../../configs/typed-css';

export function runCompilers(pathToCompilers: Array<string | string[]>) {
    if (!configs.typedCssModules) {
        startCompilers(pathToCompilers);

        return;
    }

    // Load only for opted-in projects, after the command has set NODE_ENV.
    /* eslint-disable global-require, @typescript-eslint/no-var-requires */
    const { generateCssTypes } = require('../../configs/typed-css') as {
        generateCssTypes: typeof GenerateCssTypes;
    };

    // eslint-disable-next-line global-require
    require('./load-browserslist').loadBrowserslist();
    const clientConfig =
        process.env.NODE_ENV === 'production'
            ? require('../../configs/rspack.client.prod').rspackClientConfig
            : require('../../configs/rspack.client.dev').config;
    /* eslint-enable global-require, @typescript-eslint/no-var-requires */

    generateCssTypes(clientConfig, configs.appSrc)
        .then(() => {
            startCompilers(pathToCompilers);
        })
        .catch((error: Error) => {
            console.error(error);
            process.exit(1);
        });
}

function startCompilers(pathToCompilers: Array<string | string[]>) {
    if (fs.pathExistsSync(configs.serverOutputPath)) {
        fs.removeSync(configs.serverOutputPath);
    }

    const compilers = pathToCompilers.map((pathToCompiler) => {
        const compiler = spawn(
            'node',
            Array.isArray(pathToCompiler) ? pathToCompiler : [pathToCompiler],
            {
                stdio: 'inherit',
                cwd: configs.cwd,
            },
        );

        compiler.on('error', onProcessError);
        compiler.on('close', onProcessClose);

        return compiler;
    });

    function stopCompilers(exitCode: number) {
        compilers.forEach((compiler) => compiler.kill());
        process.exit(exitCode);
    }

    // в error приходит объект ошибки, а не код для выхода
    function onProcessError(error: Error) {
        console.error(error.message);
        stopCompilers(1);
    }

    function onProcessClose(code: number | null) {
        if (code !== 0) {
            // code === null означает, что процесс убит сигналом
            stopCompilers(code ?? 1);
        }
    }
}
