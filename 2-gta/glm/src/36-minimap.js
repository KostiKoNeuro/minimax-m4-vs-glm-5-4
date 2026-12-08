// ---------------------------------------------------------------------------
// Static minimap image (north-up, covers -600..600 m)
// ---------------------------------------------------------------------------
const MAP_HALF = 600;
function buildMinimap() {
  const size = 1024, scale = size / (MAP_HALF * 2);
  const c = document.createElement('canvas'); c.width = c.height = size; const ctx = c.getContext('2d');
  const M_ = (v) => (v + MAP_HALF) * scale;
  const S = (v) => v * scale;
  ctx.fillStyle = '#1b2b2e'; ctx.fillRect(0, 0, size, size);
  // water
  ctx.fillStyle = '#0b2233'; ctx.fillRect(M_(432), 0, size - M_(432), size); ctx.fillRect(0, M_(360), size, size - M_(360));
  // beach + promenade
  ctx.fillStyle = '#5a4e34'; ctx.fillRect(0, M_(328), M_(432), S(32));
  // hill
  ctx.fillStyle = '#3d4a33'; ctx.fillRect(M_(-88), M_(-562), S(176), S(170));
  ctx.fillStyle = '#5a6a44'; ctx.fillRect(M_(-80), M_(-560), S(160), S(160));
  // ramp
  ctx.fillStyle = '#7d8a93'; ctx.fillRect(M_(-8), M_(-402), S(16), S(84));
  // docks pad
  ctx.fillStyle = '#3a4046'; ctx.fillRect(M_(328), M_(-340), S(104), S(700));
  // blocks
  for (let ix = 0; ix < 8; ix++) for (let iz = 0; iz < 8; iz++) {
    const [cx, cz] = blockCenter(ix, iz); const t = blockType(ix, iz);
    ctx.fillStyle = t === 'park' ? '#2f5a2f' : t === 'plaza' ? '#4a5056' : t === 'residential' ? '#2e3d35' : t === 'downtown' ? '#3e4a58' : '#303a42';
    ctx.fillRect(M_(cx - 30), M_(cz - 30), S(60), S(60));
  }
  // roads
  ctx.strokeStyle = '#8a949c'; ctx.lineWidth = S(16); ctx.lineCap = 'butt';
  for (const L of GRID.L) {
    ctx.beginPath(); ctx.moveTo(M_(L), M_(-328)); ctx.lineTo(M_(L), M_(328)); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(M_(-328), M_(L)); ctx.lineTo(M_(328), M_(L)); ctx.stroke();
  }
  ctx.strokeStyle = '#aab4bc'; ctx.lineWidth = S(11.4);
  for (const L of GRID.L) {
    ctx.beginPath(); ctx.moveTo(M_(L), M_(-328)); ctx.lineTo(M_(L), M_(328)); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(M_(-328), M_(L)); ctx.lineTo(M_(328), M_(L)); ctx.stroke();
  }
  // pier
  ctx.fillStyle = '#6b5a3a'; ctx.fillRect(M_(107), M_(328), S(26), S(118));
  ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(M_(120), M_(446), S(5), 0, TAU); ctx.fill();
  World.mapCanvas = c;
  World.mapScale = scale;
}
