// Importar o .zip exportado do Pybricks: abre no navegador, reconhece cada arquivo pelo NOME
// (base.py, main.py, saida_1.py ...) e diz o que mudou em relação ao repositório do GitHub.
// Nada é enviado daqui: quem publica é a tela, depois da pessoa conferir a lista.

const norm = (t) => t.replace(/^﻿/, '').replace(/\r\n?/g, '\n'); // BOM e quebras do Windows não contam como mudança
const nomeDe = (p) => p.split('/').pop();

// SHA-1 do jeito do Git (blob): permite comparar com o sha que o GitHub já informa, sem baixar o arquivo
export async function blobSha(texto) {
  const corpo = new TextEncoder().encode(texto);
  const cab = new TextEncoder().encode(`blob ${corpo.length}\0`);
  const tudo = new Uint8Array(cab.length + corpo.length);
  tudo.set(cab); tudo.set(corpo, cab.length);
  const h = await crypto.subtle.digest('SHA-1', tudo);
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// linhas acrescentadas e removidas (diferença simples por maior subsequência comum)
export function diffStats(antes, depois) {
  const a = norm(antes).split('\n'), b = norm(depois).split('\n');
  const n = a.length, m = b.length;
  if (n * m > 4_000_000) return { mais: Math.max(0, m - n), menos: Math.max(0, n - m) }; // arquivo enorme: estimativa
  let prev = new Array(m + 1).fill(0);
  for (let i = 1; i <= n; i++) {
    const cur = new Array(m + 1).fill(0);
    for (let j = 1; j <= m; j++) cur[j] = a[i - 1] === b[j - 1] ? prev[j - 1] + 1 : Math.max(prev[j], cur[j - 1]);
    prev = cur;
  }
  return { mais: m - prev[m], menos: n - prev[m] };
}

const MAX_ARQUIVO = 200_000; // mesmo limite do servidor

// zip + lista de arquivos do repositório ({ path, sha }) -> o que fazer com cada arquivo
export async function lerZip(arquivoZip, repo) {
  const { unzipSync, strFromU8 } = await import('fflate');
  let entradas;
  try {
    entradas = unzipSync(new Uint8Array(await arquivoZip.arrayBuffer()), {
      filter: (f) => !f.name.endsWith('/') && f.originalSize <= 5_000_000,
    });
  } catch {
    throw new Error('Não consegui abrir esse arquivo. Confira se é o .zip exportado do Pybricks.');
  }

  const doZip = new Map(); // nome minúsculo -> { nome, texto }
  const ignorados = [];
  const avisos = [];
  for (const [caminho, bytes] of Object.entries(entradas)) {
    const nome = nomeDe(caminho);
    if (caminho.includes('__MACOSX/') || nome.startsWith('.') || !nome) continue;
    if (!/\.py$/i.test(nome)) { ignorados.push(nome); continue; }
    if (bytes.length > MAX_ARQUIVO) { avisos.push(`${nome} é grande demais (passa de 200 KB) e foi ignorado.`); continue; }
    const chave = nome.toLowerCase();
    if (doZip.has(chave)) { avisos.push(`${nome} aparece mais de uma vez no zip; usei a primeira.`); continue; }
    doZip.set(chave, { nome, texto: norm(strFromU8(bytes)) });
  }
  if (!doZip.size) throw new Error('Não achei nenhum arquivo .py dentro do zip.');

  const porNome = new Map(); // nome minúsculo -> arquivos do repositório com esse nome
  for (const f of repo.filter((r) => /\.py$/i.test(r.path))) {
    const k = nomeDe(f.path).toLowerCase();
    porNome.set(k, [...(porNome.get(k) || []), f]);
  }

  const itens = [];
  for (const [chave, { nome, texto }] of doZip) {
    const alvos = porNome.get(chave) || [];
    if (alvos.length > 1) { avisos.push(`${nome} existe em mais de uma pasta do repositório; não sei qual atualizar e deixei de fora.`); continue; }
    if (!alvos.length) { itens.push({ path: nome, nome, texto, status: 'novo' }); continue; }
    const igual = (await blobSha(texto)) === alvos[0].sha;
    itens.push({ path: alvos[0].path, nome, texto, status: igual ? 'igual' : 'alterado' });
  }
  const foraDoZip = [...porNome.values()].flat().filter((f) => !doZip.has(nomeDe(f.path).toLowerCase())).map((f) => f.path);
  const ordem = { alterado: 0, novo: 1, igual: 2 };
  itens.sort((a, b) => ordem[a.status] - ordem[b.status] || a.path.localeCompare(b.path, 'pt', { numeric: true }));
  return { itens, ignorados, avisos, foraDoZip };
}
