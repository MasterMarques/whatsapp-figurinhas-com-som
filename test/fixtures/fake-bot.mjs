// Bot falso para os testes do painel: não conecta no WhatsApp. Mostra um QR, escreve uma linha de registro
// (com uma continuação quebrada e uma linha de biblioteca que não pode aparecer), e obedece "shutdown"/"logout".
process.send({ type: 'qr', qr: 'teste-qr-123' });
console.log(`  12:34  ✓ bot falso ligado · pacote ${process.env.STICKER_PACK_NAME} · números ${process.env.ALLOWED_NUMBERS || 'todos'}`);
console.log('           continuação da linha');
console.log('Closing session: SessionEntry { chave secreta }');
process.on('message', message => {
  if (message?.type === 'shutdown' || message?.type === 'logout') process.exit(0);
});
process.on('disconnect', () => process.exit(0));
setInterval(() => {}, 1000);
