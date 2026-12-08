(() => {
  'use strict';

  const canvas = document.querySelector('#game');
  const ctx = canvas.getContext('2d');
  const ui = {
    level: document.querySelector('#level-name'), index: document.querySelector('#level-index'),
    shards: document.querySelector('#shard-count'), lives: document.querySelector('#life-count'),
    sound: document.querySelector('#sound-toggle'), demo: document.querySelector('#demo-button'),
    announce: document.querySelector('#announcement')
  };

  const levels = [
    {
      name: 'Training Cell', accent: '#64f0d0', map: [
        '###############', '#P....g.......#', '#..###.####...#', '#..#...#......#',
        '#..#E..#..g...#', '#..#...#......#', '#..#######.D..#', '#.............#', '###############'
      ], enemies: [{ path: [[4,3],[4,4],[4,5]], speed: 700 }], shards: 2
    },
    {
      name: 'Amber Archive', accent: '#f4ba68', map: [
        '###############', '#P...#....g...#', '#.#..#..##....#', '#.#..#.....#..#',
        '#g...E..#..g.D#', '#.#..#..#.....#', '#.#.....#...#.#', '#...g...#.....#', '###############'
      ], enemies: [{ path: [[5,3],[5,4],[5,5]], speed: 560 }, { path: [[10,2],[10,3],[10,4],[10,5]], speed: 520 }], shards: 4
    },
    {
      name: 'Reactor Core', accent: '#c18bff', map: [
        '###############', '#P..g...#.....#', '#..##...#..E..#', '#....#..#.....#',
        '#g..E....^..gD#', '#..#...#..#...#', '#......#......#', '#..g..........#', '###############'
      ], enemies: [{ path: [[4,3],[4,4],[4,5]], speed: 500 }, { path: [[11,2],[11,3],[11,4]], speed: 460 }], shards: 4
    }
  ];

  const W = canvas.width, H = canvas.height, TILE = 52, BOARD_X = 90, BOARD_Y = 126;
  let levelIndex = 0, board, player, enemies, particles = [], lives = 3, soundOn = true;
  let lastTime = 0, enemyClock = 0, moveBusy = false, gameState = 'playing', soundCtx = null, musicTimer = null, audioBus = null;

  const palette = {
    bg: '#08151e', panel: '#0c1b25', floor: '#0d202a', floor2: '#10252f', wall: '#132934', wallEdge: '#24404a',
    text: '#edf7f7', muted: '#78909a', mint: '#64f0d0', gold: '#f7c36d', coral: '#ff7d8d', violet: '#c18bff'
  };

  function initLevel(index) {
    levelIndex = index;
    const spec = levels[index];
    board = spec.map.map(row => row.split(''));
    let spawn = [1, 1];
    for (let y = 0; y < board.length; y++) for (let x = 0; x < board[y].length; x++) {
      if (board[y][x] === 'P') { spawn = [x, y]; board[y][x] = '.'; }
      if (board[y][x] === 'E') board[y][x] = '.';
    }
    player = { x: spawn[0], y: spawn[1], px: spawn[0], py: spawn[1], tx: spawn[0], ty: spawn[1], facing: 1, invuln: 0 };
    enemies = spec.enemies.map((e, i) => ({ path: e.path, step: i % 2 ? 2 : 0, x: e.path[i % 2 ? 2 : 0][0], y: e.path[i % 2 ? 2 : 0][1], speed: e.speed, clock: 0, phase: i * 1.9 }));
    particles = []; enemyClock = 0; gameState = 'playing'; moveBusy = false;
    ui.level.textContent = spec.name;
    ui.index.textContent = `${String(index + 1).padStart(2, '0')} / 03`;
    updateHUD();
    announce(`${spec.name}. Collect ${spec.shards} shards and find the gate.`);
  }

  function updateHUD() {
    const left = board.flat().filter(t => t === 'g').length;
    ui.shards.textContent = `${levels[levelIndex].shards - left} / ${levels[levelIndex].shards}`;
    ui.lives.textContent = String(lives);
  }
  function announce(message) { ui.announce.textContent = message; }
  function cell(x, y) { return board[y]?.[x] ?? '#'; }
  function walkable(x, y) { return cell(x, y) !== '#'; }

  function startSound() {
    if (!soundOn) return;
    if (!soundCtx) soundCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (soundCtx.state === 'suspended') soundCtx.resume();
    if (!audioBus) {
      audioBus = soundCtx.createGain(); audioBus.gain.value = .68; audioBus.connect(soundCtx.destination);
    }
    if (!musicTimer) {
      const notes = [146.83, 174.61, 220, 196]; let i = 0;
      musicTimer = setInterval(() => {
        if (!soundOn || !soundCtx) return;
        const osc = soundCtx.createOscillator(), gain = soundCtx.createGain(), filter = soundCtx.createBiquadFilter();
        osc.type = 'triangle'; osc.frequency.value = notes[i++ % notes.length];
        filter.type = 'lowpass'; filter.frequency.value = 420;
        gain.gain.setValueAtTime(0.0001, soundCtx.currentTime); gain.gain.exponentialRampToValueAtTime(0.018, soundCtx.currentTime + .18); gain.gain.exponentialRampToValueAtTime(0.0001, soundCtx.currentTime + 1.7);
        osc.connect(filter).connect(gain).connect(audioBus); osc.start(); osc.stop(soundCtx.currentTime + 1.75);
      }, 1500);
    }
  }
  function tone(freq, duration, type = 'sine', volume = 0.055, endFreq = freq) {
    if (!soundOn || !soundCtx) return;
    const o = soundCtx.createOscillator(), g = soundCtx.createGain(); o.type = type;
    o.frequency.setValueAtTime(freq, soundCtx.currentTime); o.frequency.exponentialRampToValueAtTime(Math.max(1, endFreq), soundCtx.currentTime + duration);
    g.gain.setValueAtTime(volume, soundCtx.currentTime); g.gain.exponentialRampToValueAtTime(.0001, soundCtx.currentTime + duration);
    o.connect(g).connect(audioBus || soundCtx.destination); o.start(); o.stop(soundCtx.currentTime + duration);
  }
  function chime(kind) {
    if (kind === 'shard') { tone(620, .1, 'sine', .04, 920); setTimeout(() => tone(920, .12, 'sine', .032, 1250), 65); }
    if (kind === 'gate') { [392, 494, 659].forEach((f, i) => setTimeout(() => tone(f, .38, 'triangle', .04, f * 1.2), i * 100)); }
    if (kind === 'bump') tone(145, .065, 'square', .018, 85);
    if (kind === 'hit') { tone(180, .28, 'sawtooth', .05, 60); setTimeout(() => tone(440, .15, 'sine', .025, 220), 120); }
    if (kind === 'clear') { [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => tone(f, .42, 'triangle', .045, f * 1.06), i * 110)); }
  }

  function move(dx, dy, scripted = false) {
    if (gameState !== 'playing' || (moveBusy && !scripted)) return;
    const nx = player.tx + dx, ny = player.ty + dy;
    if (!walkable(nx, ny)) { chime('bump'); return; }
    const gateLocked = cell(nx, ny) === 'D' && board.flat().includes('g');
    if (gateLocked) { chime('bump'); announce('The gate needs every shard.'); return; }
    player.facing = dx || player.facing;
    player.tx = nx; player.ty = ny; moveBusy = true;
    const tile = cell(nx, ny);
    if (tile === 'g') {
      board[ny][nx] = '.'; chime('shard'); burst(nx, ny, palette.gold, 16); updateHUD();
      if (!board.flat().includes('g')) { chime('gate'); announce('All shards found. Gate unlocked!'); }
    } else if (tile === 'D') {
      burst(nx, ny, levels[levelIndex].accent, 28); chime('clear'); gameState = 'cleared'; announce(`${levels[levelIndex].name} cleared!`);
      setTimeout(() => {
        if (levelIndex < levels.length - 1) initLevel(levelIndex + 1);
        else { gameState = 'complete'; announce('All three sectors cleared. Nice run!'); }
      }, 1350);
    }
  }

  function loseLife() {
    if (player.invuln > 0 || gameState !== 'playing') return;
    lives--; player.invuln = 1.35; chime('hit'); burst(player.x, player.y, palette.coral, 20); updateHUD();
    if (lives <= 0) { lives = 3; updateHUD(); announce('Sentry contact. Restarting the sector.'); initLevel(levelIndex); }
    else { player.x = player.px; player.y = player.py; player.tx = player.px; player.ty = player.py; announce('Sentry contact. Watch their patrol.'); }
  }

  function burst(x, y, color, count) {
    const cx = BOARD_X + x * TILE + TILE / 2, cy = BOARD_Y + y * TILE + TILE / 2;
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2, s = 30 + Math.random() * 130;
      particles.push({ x: cx, y: cy, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: .45 + Math.random() * .55, max: .9, color, r: 1 + Math.random() * 3 });
    }
  }

  function update(dt) {
    player.x += (player.tx - player.x) * Math.min(1, dt * 13);
    player.y += (player.ty - player.y) * Math.min(1, dt * 13);
    if (Math.abs(player.x - player.tx) + Math.abs(player.y - player.ty) < .025) {
      player.x = player.tx; player.y = player.ty; player.px = player.tx; player.py = player.ty; moveBusy = false;
    }
    player.invuln = Math.max(0, player.invuln - dt);
    enemyClock += dt * 1000;
    for (const e of enemies) {
      e.clock += dt * 1000;
      if (e.clock >= e.speed && gameState === 'playing') {
        e.clock = 0; e.step = (e.step + 1) % e.path.length; [e.x, e.y] = e.path[e.step];
        if (Math.abs(e.x - player.tx) + Math.abs(e.y - player.ty) === 0) loseLife();
      }
      if (Math.abs(e.x - player.x) + Math.abs(e.y - player.y) < .42) loseLife();
    }
    const t = performance.now() / 1000;
    if (cell(player.tx, player.ty) === '^' && Math.sin(t * 4) > .5) loseLife();
    particles = particles.filter(p => p.life > 0);
    for (const p of particles) { p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= .985; p.vy *= .985; }
  }

  function roundedRect(x, y, w, h, r, fill, stroke) {
    ctx.beginPath(); ctx.roundRect(x, y, w, h, r); ctx.fillStyle = fill; ctx.fill();
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 1; ctx.stroke(); }
  }
  function draw() {
    const t = performance.now() / 1000, accent = levels[levelIndex].accent;
    ctx.fillStyle = palette.bg; ctx.fillRect(0, 0, W, H);
    // Quiet star-grid texture keeps the playfield atmospheric without competing with the maze.
    ctx.save(); ctx.globalAlpha = .25;
    for (let y = 18; y < H; y += 34) for (let x = 16; x < W; x += 34) {
      ctx.fillStyle = (Math.sin(x * .09 + y * .07) > .8) ? '#5b7a84' : '#1a3039';
      ctx.fillRect(x, y, 1.3, 1.3);
    }
    ctx.restore();

    // Header panel
    roundedRect(24, 22, 912, 82, 11, '#0b1b25', '#1b343e');
    ctx.fillStyle = accent; ctx.shadowColor = accent; ctx.shadowBlur = 12; ctx.beginPath(); ctx.arc(48, 49, 4, 0, Math.PI * 2); ctx.fill(); ctx.shadowBlur = 0;
    ctx.fillStyle = '#8299a1'; ctx.font = '11px "DM Mono", monospace'; ctx.letterSpacing = '2px'; ctx.fillText('SECTOR  /  ' + String(levelIndex + 1).padStart(2, '0'), 62, 53);
    ctx.letterSpacing = '0px'; ctx.fillStyle = '#f0f8f8'; ctx.font = '600 20px "Space Grotesk", sans-serif'; ctx.fillText(levels[levelIndex].name, 43, 83);
    ctx.textAlign = 'right'; ctx.fillStyle = '#637d86'; ctx.font = '10px "DM Mono", monospace'; ctx.fillText('SHARDS', 755, 49);
    ctx.fillStyle = palette.gold; ctx.font = '500 18px "DM Mono", monospace'; ctx.fillText(`${levels[levelIndex].shards - board.flat().filter(a => a === 'g').length} / ${levels[levelIndex].shards}`, 758, 77);
    ctx.fillStyle = '#637d86'; ctx.font = '10px "DM Mono", monospace'; ctx.fillText('LIVES', 859, 49);
    ctx.textAlign = 'left';
    for (let i = 0; i < 3; i++) { ctx.fillStyle = i < lives ? palette.coral : '#273b43'; ctx.font = '18px sans-serif'; ctx.fillText('♥', 833 + i * 17, 78); }
    ctx.textAlign = 'left';

    // Board frame and tiles
    roundedRect(BOARD_X - 12, BOARD_Y - 12, 15 * TILE + 24, 9 * TILE + 24, 12, '#0a1821', '#1e3944');
    for (let y = 0; y < board.length; y++) for (let x = 0; x < board[y].length; x++) {
      const px = BOARD_X + x * TILE, py = BOARD_Y + y * TILE, tile = board[y][x];
      if (tile === '#') {
        roundedRect(px + 2, py + 2, TILE - 4, TILE - 4, 8, palette.wall, palette.wallEdge);
        ctx.fillStyle = '#203a44'; ctx.fillRect(px + 9, py + 8, TILE - 18, 1);
        ctx.fillStyle = '#0b1b23'; ctx.fillRect(px + 9, py + TILE - 9, TILE - 18, 1);
        ctx.fillStyle = '#33515a88'; ctx.fillRect(px + 8, py + 8, 2, 2); ctx.fillRect(px + TILE - 10, py + TILE - 10, 2, 2);
      } else {
        roundedRect(px + 2, py + 2, TILE - 4, TILE - 4, 8, (x + y) % 3 ? palette.floor : palette.floor2, '#17303a');
        if (tile === 'g') drawShard(px + TILE / 2, py + TILE / 2, t, accent);
        if (tile === 'D') drawGate(px + TILE / 2, py + TILE / 2, t, board.flat().includes('g'));
        if (tile === '^') drawHazard(px + TILE / 2, py + TILE / 2, t);
      }
    }

    for (const e of enemies) drawEnemy(BOARD_X + e.x * TILE + TILE / 2, BOARD_Y + e.y * TILE + TILE / 2, t + e.phase, accent);
    if (!(player.invuln > 0 && Math.floor(t * 14) % 2)) drawPlayer(BOARD_X + player.x * TILE + TILE / 2, BOARD_Y + player.y * TILE + TILE / 2, t, accent, player.facing);
    for (const p of particles) { ctx.globalAlpha = Math.max(0, p.life / p.max); ctx.fillStyle = p.color; ctx.shadowColor = p.color; ctx.shadowBlur = 9; ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill(); }
    ctx.globalAlpha = 1; ctx.shadowBlur = 0;

    // Footer inside game canvas
    ctx.fillStyle = '#617780'; ctx.font = '10px "DM Mono", monospace'; ctx.fillText('MOVE  /  W A S D   OR   ARROW KEYS', 30, 603);
    ctx.textAlign = 'right'; ctx.fillStyle = '#506770'; ctx.fillText('NEON MAZE RUNNER     •     BUILD 01', 930, 603); ctx.textAlign = 'left';

    if (gameState === 'complete') drawOverlay('ALL SECTORS CLEAR', 'Nice run, maze runner.', 'Press any direction to play again');
    else if (gameState === 'cleared') drawOverlay('GATE OPEN', 'Sector complete', 'Next sector loading…');
  }

  function drawShard(x, y, t, accent) {
    const pulse = 1 + Math.sin(t * 4.5) * .08, r = 10 * pulse;
    ctx.save(); ctx.translate(x, y); ctx.rotate(Math.PI / 4 + Math.sin(t * 1.7) * .08);
    ctx.shadowColor = palette.gold; ctx.shadowBlur = 15;
    ctx.fillStyle = '#f8c975'; ctx.beginPath(); ctx.roundRect(-r * .72, -r * .72, r * 1.44, r * 1.44, 3); ctx.fill();
    ctx.shadowBlur = 0; ctx.fillStyle = '#fff1bd'; ctx.beginPath(); ctx.moveTo(-r * .3, -r * .35); ctx.lineTo(r * .25, -r * .55); ctx.lineTo(r * .46, r * .08); ctx.closePath(); ctx.fill();
    ctx.restore();
    ctx.globalAlpha = .4 + .3 * Math.sin(t * 4); ctx.strokeStyle = accent; ctx.beginPath(); ctx.arc(x, y, 18 + Math.sin(t * 3) * 2, 0, Math.PI * 2); ctx.stroke(); ctx.globalAlpha = 1;
  }
  function drawGate(x, y, t, locked) {
    const color = locked ? '#607782' : levels[levelIndex].accent;
    ctx.save(); ctx.translate(x, y); ctx.shadowColor = color; ctx.shadowBlur = locked ? 5 : 18;
    ctx.strokeStyle = color; ctx.lineWidth = 3; ctx.beginPath(); ctx.roundRect(-14, -17, 28, 34, [12, 12, 3, 3]); ctx.stroke();
    ctx.globalAlpha = locked ? .16 : .22 + .12 * Math.sin(t * 5); ctx.fillStyle = color; ctx.fill(); ctx.globalAlpha = 1;
    ctx.fillStyle = color; ctx.beginPath(); ctx.arc(5, 1, 2.4, 0, Math.PI * 2); ctx.fill(); ctx.restore();
  }
  function drawHazard(x, y, t) {
    const warning = Math.sin(t * 4) > .45;
    ctx.save(); ctx.translate(x, y); ctx.globalAlpha = warning ? .9 : .35; ctx.fillStyle = warning ? '#ff776f' : '#a54955'; ctx.shadowColor = '#ff615d'; ctx.shadowBlur = warning ? 15 : 3;
    ctx.beginPath(); ctx.moveTo(0, -13); ctx.lineTo(12, 10); ctx.lineTo(-12, 10); ctx.closePath(); ctx.fill(); ctx.shadowBlur = 0;
    ctx.fillStyle = '#321d2a'; ctx.font = 'bold 14px sans-serif'; ctx.textAlign = 'center'; ctx.fillText('!', 0, 6); ctx.textAlign = 'left'; ctx.restore();
  }
  function drawEnemy(x, y, t, accent) {
    const bob = Math.sin(t * 5) * 2;
    ctx.save(); ctx.translate(x, y + bob); ctx.shadowColor = '#ff7182'; ctx.shadowBlur = 13;
    ctx.fillStyle = '#a84962'; ctx.beginPath(); ctx.roundRect(-15, -14, 30, 28, 10); ctx.fill();
    ctx.shadowBlur = 0; ctx.fillStyle = '#ec7182'; ctx.beginPath(); ctx.roundRect(-11, -10, 22, 20, 7); ctx.fill();
    ctx.fillStyle = '#351f31'; ctx.beginPath(); ctx.roundRect(-7, -4, 14, 9, 4); ctx.fill();
    ctx.fillStyle = '#fff0ce'; ctx.shadowColor = '#fff0ce'; ctx.shadowBlur = 5; ctx.beginPath(); ctx.arc(-3, 0, 1.8, 0, Math.PI * 2); ctx.arc(3, 0, 1.8, 0, Math.PI * 2); ctx.fill();
    ctx.shadowBlur = 0; ctx.strokeStyle = '#ff9a9d'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(-8, -12); ctx.lineTo(-11, -18); ctx.moveTo(8, -12); ctx.lineTo(11, -18); ctx.stroke();
    ctx.restore();
  }
  function drawPlayer(x, y, t, accent, facing) {
    const bob = Math.sin(t * 9) * 1.5;
    ctx.save(); ctx.translate(x, y + bob); ctx.shadowColor = palette.mint; ctx.shadowBlur = 15;
    ctx.fillStyle = '#2ea995'; ctx.beginPath(); ctx.ellipse(0, 3, 15, 14, 0, 0, Math.PI * 2); ctx.fill();
    ctx.shadowBlur = 0; ctx.fillStyle = '#75ffe0'; ctx.beginPath(); ctx.ellipse(0, -2, 12, 11, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#163b42'; ctx.beginPath(); ctx.ellipse(facing > 0 ? 3 : -3, -1, 6, 5, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fff2ce'; ctx.beginPath(); ctx.arc(facing > 0 ? 5 : -5, -1, 2.3, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#c7fff0'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(0, -5, 12, Math.PI + .2, Math.PI * 2 - .2); ctx.stroke();
    ctx.restore();
  }
  function drawOverlay(title, subtitle, hint) {
    ctx.fillStyle = '#07111ad9'; ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center'; ctx.shadowColor = levels[levelIndex].accent; ctx.shadowBlur = 18; ctx.fillStyle = levels[levelIndex].accent; ctx.font = '500 13px "DM Mono", monospace'; ctx.fillText(title, W / 2, H / 2 - 14);
    ctx.shadowBlur = 0; ctx.fillStyle = '#eff9f8'; ctx.font = '600 28px "Space Grotesk", sans-serif'; ctx.fillText(subtitle, W / 2, H / 2 + 25);
    ctx.fillStyle = '#8ca4ab'; ctx.font = '12px "DM Mono", monospace'; ctx.fillText(hint, W / 2, H / 2 + 54); ctx.textAlign = 'left';
  }

  function frame(now) {
    const dt = Math.min(.04, (now - lastTime) / 1000 || 0); lastTime = now;
    update(dt); draw(); requestAnimationFrame(frame);
  }
  function keyMove(key) {
    const dirs = { ArrowUp: [0,-1], w: [0,-1], W: [0,-1], ArrowDown: [0,1], s: [0,1], S: [0,1], ArrowLeft: [-1,0], a: [-1,0], A: [-1,0], ArrowRight: [1,0], d: [1,0], D: [1,0] };
    if (gameState === 'complete') { lives = 3; initLevel(0); return; }
    const dir = dirs[key]; if (dir) { startSound(); move(dir[0], dir[1]); }
  }
  window.addEventListener('keydown', e => {
    if (['ArrowUp','ArrowDown','ArrowLeft','ArrowRight',' '].includes(e.key)) e.preventDefault();
    if (e.key === ' ' && !e.repeat) startSound(); else if (!e.repeat) keyMove(e.key);
  });

  ui.sound.addEventListener('click', () => {
    soundOn = !soundOn; ui.sound.innerHTML = soundOn ? '♫ <span>Sound on</span>' : '♪ <span>Sound off</span>';
    ui.sound.setAttribute('aria-label', soundOn ? 'Turn sound off' : 'Turn sound on'); if (soundOn) startSound();
    else if (musicTimer) { clearInterval(musicTimer); musicTimer = null; }
  });

  ui.demo.addEventListener('click', () => {
    if (gameState === 'complete' || levelIndex !== 0) { lives = 3; initLevel(0); }
    startSound();
    // A safe, readable tour through the first room; any key stops the demo and returns control.
    let cancelled = false; const cancel = () => { cancelled = true; window.removeEventListener('keydown', cancel); };
    window.addEventListener('keydown', cancel, { once: true });
    (async () => {
      await new Promise(r => setTimeout(r, 350));
      for (let i = 0; i < 10 && !cancelled; i++) { move(1,0,true); await new Promise(r => setTimeout(r, 270)); }
      await new Promise(r => setTimeout(r, 550));
      for (let i = 0; i < 3 && !cancelled; i++) { move(0,1,true); await new Promise(r => setTimeout(r, 270)); }
      await new Promise(r => setTimeout(r, 380)); if (!cancelled) move(-1,0,true);
      await new Promise(r => setTimeout(r, 320)); if (!cancelled) move(1,0,true);
      await new Promise(r => setTimeout(r, 350));
      for (let i = 0; i < 2 && !cancelled; i++) { move(0,1,true); await new Promise(r => setTimeout(r, 270)); }
    })();
  });

  initLevel(0); requestAnimationFrame(frame);
})();
