import { configs } from '../../configs/app-configs';
import { checkModuleContractsOutput } from '../util/module-contracts/build-module-contracts';
import { runCompilers } from '../util/run-compilers';

process.env.BABEL_ENV = 'production';
process.env.NODE_ENV = 'production';

const compilersCommands: Array<string | string[]> = [require.resolve('./client')];

if (!configs.clientOnly) {
    compilersCommands.push(require.resolve('./server'));
}

checkModuleContractsOutput(configs);
runCompilers(compilersCommands);
