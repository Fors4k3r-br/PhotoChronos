import assert from 'node:assert/strict';
import { getGroupDropPosition } from '../src/js/reorder.js';

const rect = { left: 100, top: 200, right: 300, bottom: 400, width: 200, height: 200 };
assert.equal(getGroupDropPosition(rect, 105, 300), 'before', 'Borda esquerda deve inserir antes do grupo.');
assert.equal(getGroupDropPosition(rect, 295, 300), 'after', 'Borda direita deve inserir depois do grupo.');
assert.equal(getGroupDropPosition(rect, 200, 205), 'before', 'Borda superior deve inserir antes do grupo.');
assert.equal(getGroupDropPosition(rect, 200, 395), 'after', 'Borda inferior deve inserir depois do grupo.');
assert.equal(getGroupDropPosition(rect, 200, 300), 'inside', 'Centro deve continuar adicionando a foto ao grupo.');
console.log('OK: zonas de inserção antes/depois e zona central do grupo validadas.');
