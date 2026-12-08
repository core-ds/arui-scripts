/* eslint-disable @typescript-eslint/no-var-requires */
const fs = require('fs');
const { parseSync, traverse, types: t } = require('@babel/core');

const { HEADER } = require('./constants');

function declaration(source, settings = {}) {
    const ast = parseSync(source, { babelrc: false, configFile: false, sourceType: 'unambiguous' });
    const names = new Set();
    let named = !!settings.namedExport;

    function collect(object) {
        object.properties.forEach((property) => {
            if (!t.isObjectProperty(property) || property.computed) {
                throw new Error('Unsupported CSS Modules export property');
            }
            names.add(t.isIdentifier(property.key) ? property.key.name : property.key.value);
        });
    }
    traverse(ast, {
        AssignmentExpression({ node }) {
            if (!t.isMemberExpression(node.left) || !t.isObjectExpression(node.right)) return;
            const key = node.left.computed ? node.left.property.value : node.left.property.name;

            if (
                key === 'locals' ||
                (t.isIdentifier(node.left.object, { name: 'module' }) && key === 'exports')
            )
                collect(node.right);
        },
        ExportDefaultDeclaration({ node }) {
            if (t.isObjectExpression(node.declaration)) collect(node.declaration);
        },
        ExportNamedDeclaration({ node }) {
            if (!t.isVariableDeclaration(node.declaration)) return;
            named = true;
            node.declaration.declarations.forEach(({ id }) => {
                if (!t.isIdentifier(id)) throw new Error('Unsupported CSS Modules named export');
                names.add(id.name);
            });
        },
    });
    const keys = [...names].sort();

    return (
        HEADER +
        (named
            ? `${
                  keys.length
                      ? keys.map((key) => `export const ${key}: string;`).join('\n')
                      : 'export {};'
              }\n`
            : `declare const styles: {\n${keys
                  .map((key) => `    readonly ${JSON.stringify(key)}: string;`)
                  .join('\n')}\n};\n${
                  settings.esModule === false ? 'export = styles;' : 'export default styles;'
              }\n`)
    );
}

function writeDeclaration(filename, content) {
    if (fs.existsSync(filename)) {
        const previous = fs.readFileSync(filename, 'utf8');

        if (!previous.startsWith(HEADER))
            throw new Error(`Refusing to overwrite handwritten CSS types: ${filename}`);
        if (previous === content) return;
    }
    const temporary = `${filename}.${process.pid}.${Math.random().toString(16).slice(2)}.tmp`;

    try {
        fs.writeFileSync(temporary, content);
        fs.renameSync(temporary, filename);
    } finally {
        if (fs.existsSync(temporary)) fs.unlinkSync(temporary);
    }
}

function loader(source, map, meta) {
    if (
        this.resourcePath.endsWith('.module.css') &&
        !/[\\/]node_modules[\\/]/.test(this.resourcePath)
    ) {
        writeDeclaration(`${this.resourcePath}.d.ts`, declaration(source, this.getOptions()));
    }
    this.callback(null, source, map, meta);
}
module.exports = loader;
module.exports.declaration = declaration;
module.exports.HEADER = HEADER;
