// Importação do .zip do Pybricks: reconhece os arquivos pelo nome e separa igual / alterado / novo.
import { test, expect } from '@playwright/test';
import { zipSync, strToU8 } from 'fflate';
import { lerZip, blobSha, diffStats } from '../src/lib/zipImport.js';

const arquivo = (mapa) => {
  const bytes = zipSync(Object.fromEntries(Object.entries(mapa).map(([k, v]) => [k, strToU8(v)])));
  return { arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) };
};

test('sha de blob do Git bate com o do próprio Git', async () => {
  // git hash-object de "hello\n" = ce013625030ba8dba906f756967f9e9ca394464a
  expect(await blobSha('hello\n')).toBe('ce013625030ba8dba906f756967f9e9ca394464a');
});

test('zip do Pybricks: casa por nome, ignora pasta, maiúsculas e quebra de linha do Windows', async () => {
  const igual = 'from base import *\n\ndef executar():\n    return True\n';
  const repo = [
    { path: 'main.py', sha: await blobSha('print("velho")\n') },
    { path: 'base.py', sha: await blobSha(igual) },
    { path: 'saida_1.py', sha: await blobSha('x = 1\n') },
    { path: 'saida_2.py', sha: await blobSha('y = 2\n') },
    { path: 'index.html', sha: 'aaa' },
  ];
  const zip = arquivo({
    'meu-projeto/main.py': 'print("novo")\r\n',          // alterado (e com quebra de linha do Windows)
    'meu-projeto/BASE.PY': igual.replace(/\n/g, '\r\n'), // igual, mesmo com maiúsculas e CRLF
    'meu-projeto/saida_1.py': 'x = 1\nz = 3\n',          // alterado
    'meu-projeto/saida_9.py': 'novo = True\n',           // não existe no repositório
    'meu-projeto/leia-me.txt': 'oi',                      // não é .py
    '__MACOSX/meu-projeto/._main.py': 'lixo',
  });
  const r = await lerZip(zip, repo);
  const por = Object.fromEntries(r.itens.map((i) => [i.path, i.status]));
  expect(por).toEqual({ 'main.py': 'alterado', 'saida_1.py': 'alterado', 'saida_9.py': 'novo', 'base.py': 'igual' });
  expect(r.itens.find((i) => i.path === 'main.py').texto).toBe('print("novo")\n'); // sem \r
  expect(r.ignorados).toEqual(['leia-me.txt']);
  expect(r.foraDoZip).toEqual(['saida_2.py']);
});

test('zip inválido e zip sem .py dão mensagem clara', async () => {
  await expect(lerZip({ arrayBuffer: async () => new TextEncoder().encode('isto não é um zip').buffer }, [])).rejects.toThrow(/\.zip exportado do Pybricks/);
  await expect(lerZip(arquivo({ 'a.txt': 'oi' }), [])).rejects.toThrow(/nenhum arquivo \.py/);
});

test('contagem de linhas mudadas', () => {
  expect(diffStats('a\nb\nc\n', 'a\nx\nc\nd\n')).toEqual({ mais: 2, menos: 1 });
  expect(diffStats('igual\n', 'igual\n')).toEqual({ mais: 0, menos: 0 });
});
