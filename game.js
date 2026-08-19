// game.js — Stage 1 + Stage 2 integration
// - Scales a 1200x700 canvas responsively
// - State machine: MENU, HOW_TO_PLAY, SETTINGS, PLAYING, PAUSED, etc.
// - Particle system, portal, background (kept lightweight)
// - Player, physics, collision with simple platforms (Training Sector)
// - Camera, HUD (DOM), pause, touch controls

(() => {
  // Config
  const DESIGN_WIDTH = 1200;
  const DESIGN_HEIGHT = 700;

  // Movement / physics constants (per Stage 2 spec)
  const MAX_SPEED = 280; // px/s
  const ACCEL = 1800; // px/s^2
  const FRICTION = 2200; // px/s^2
  const GRAVITY = 1600; // px/s^2
  const JUMP_V = -600; // px/s

  // Level bounds
  const LEVEL_WIDTH = 1600; // between 1200-1800 as requested
  const LEVEL_HEIGHT = DESIGN_HEIGHT; // single-screen height for now

  // Performance limits
  const MAX_PARTICLES = 120;

  // DOM references
  const canvas = document.getElementById('gameCanvas');
  const ctx = canvas.getContext('2d');
  const uiRoot = document.getElementById('ui');

  // UI buttons
  const playBtn = document.getElementById('playBtn');
  const howtoBtn = document.getElementById('howtoBtn');
  const settingsBtn = document.getElementById('settingsBtn');

  // Overlays already present in index.html
  const overlayHow = document.getElementById('overlay-howto');
  const overlaySettings = document.getElementById('overlay-settings');
  const playComing = document.getElementById('playComing');

  const sfxToggle = document.getElementById('sfxToggle');
  const musicToggle = document.getElementById('musicToggle');
  const reducedToggle = document.getElementById('reducedToggle');

  const titleEl = document.getElementById('title');
  const subtitleEl = document.getElementById('subtitle');

  // State
  const State = {
    MENU: 'MENU',
    HOWTO: 'HOWTO',
    SETTINGS: 'SETTINGS',
    PLAYING: 'PLAYING',
    PAUSED: 'PAUSED',
    GAME_OVER: 'GAME_OVER',
    VICTORY: 'VICTORY'
  };

  let gameState = State.MENU;

  // Canvas resize / DPR scaling
  function resizeCanvas() {
    const containerW = window.innerWidth;
    const containerH = window.innerHeight;

    // Maintain aspect ratio
    const targetRatio = DESIGN_WIDTH / DESIGN_HEIGHT;
    let drawWidth = containerW;
    let drawHeight = Math.round(drawWidth / targetRatio);
    if (drawHeight > containerH) {
      drawHeight = containerH;
      drawWidth = Math.round(drawHeight * targetRatio);
    }

    canvas.style.width = drawWidth + 'px';
    canvas.style.height = drawHeight + 'px';

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(DESIGN_WIDTH * dpr * (drawWidth / DESIGN_WIDTH));
    canvas.height = Math.round(DESIGN_HEIGHT * dpr * (drawHeight / DESIGN_HEIGHT));
    ctx.setTransform(dpr * (drawWidth / DESIGN_WIDTH), 0, 0, dpr * (drawHeight / DESIGN_HEIGHT), 0, 0);

    // Keep pixel-perfect virtual resolution
  }

  window.addEventListener('resize', resizeCanvas);

  // Simple utility
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

  // Input manager
  const Input = {
    left: false,
    right: false,
    up: false,
    touchLeft: false,
    touchRight: false,
    touchJump: false
  };

  function setupKeyboard() {
    window.addEventListener('keydown', (e) => {
      if (e.repeat) return; // ignore repeat for initial input handling
      if (e.code === 'KeyA' || e.code === 'ArrowLeft') Input.left = true;
      if (e.code === 'KeyD' || e.code === 'ArrowRight') Input.right = true;
      if (e.code === 'KeyW' || e.code === 'ArrowUp' || e.code === 'Space') Input.up = true;

      if (e.code === 'Escape') togglePause();
    });
    window.addEventListener('keyup', (e) => {
      if (e.code === 'KeyA' || e.code === 'ArrowLeft') Input.left = false;
      if (e.code === 'KeyD' || e.code === 'ArrowRight') Input.right = false;
      if (e.code === 'KeyW' || e.code === 'ArrowUp' || e.code === 'Space') Input.up = false;
    });
  }

  // Touch controls (mobile)
  let touchControlsEl = null;
  function createTouchControls() {
    if (!('ontouchstart' in window)) return;
    touchControlsEl = document.createElement('div');
    touchControlsEl.className = 'touch-controls';
    touchControlsEl.style.position = 'fixed';
    touchControlsEl.style.bottom = '20px';
    touchControlsEl.style.left = '0';
    touchControlsEl.style.right = '0';
    touchControlsEl.style.display = 'flex';
    touchControlsEl.style.justifyContent = 'space-between';
    touchControlsEl.style.pointerEvents = 'none';
    touchControlsEl.style.zIndex = 8;

    const leftGroup = document.createElement('div');
    leftGroup.style.display = 'flex';
    leftGroup.style.gap = '8px';
    leftGroup.style.marginLeft = '12px';

    const btnLeft = createTouchButton('◀', () => { Input.touchLeft = true; }, () => { Input.touchLeft = false; });
    const btnRight = createTouchButton('▶', () => { Input.touchRight = true; }, () => { Input.touchRight = false; });
    leftGroup.appendChild(btnLeft);
    leftGroup.appendChild(btnRight);

    const jumpGroup = document.createElement('div');
    jumpGroup.style.marginRight = '12px';
    const btnJump = createTouchButton('JUMP', () => { Input.touchJump = true; }, () => { Input.touchJump = false; });
    jumpGroup.appendChild(btnJump);

    touchControlsEl.appendChild(leftGroup);
    touchControlsEl.appendChild(jumpGroup);

    uiRoot.appendChild(touchControlsEl);
  }
  function createTouchButton(label, onDown, onUp) {
    const b = document.createElement('button');
    b.className = 'btn touch';
    b.textContent = label;
    b.style.pointerEvents = 'auto';
    b.style.minWidth = '84px';
    b.style.height = '56px';
    b.style.borderRadius = '12px';
    b.style.opacity = '0.9';
    b.style.backdropFilter = 'blur(6px)';
    b.style.background = 'rgba(255,255,255,0.03)';
    b.addEventListener('touchstart', (e) => { e.preventDefault(); onDown(); });
    b.addEventListener('touchend', (e) => { e.preventDefault(); onUp(); });
    b.addEventListener('mousedown', (e) => { e.preventDefault(); onDown(); });
    b.addEventListener('mouseup', (e) => { e.preventDefault(); onUp(); });
    return b;
  }

  // Simple particle system
  class Particle {
    constructor(x, y, vx, vy, size, life, color) {
      this.x = x; this.y = y; this.vx = vx; this.vy = vy;
      this.size = size; this.life = life; this.maxLife = life; this.color = color;
    }
    update(dt) {
      this.life -= dt;
      this.x += this.vx * dt;
      this.y += this.vy * dt;
    }
    draw(ctx) {
      const t = clamp(this.life / this.maxLife, 0, 1);
      ctx.globalAlpha = t * 0.9;
      ctx.fillStyle = this.color;
      ctx.beginPath();
      ctx.arc(this.x, this.y, this.size * t, 0, Math.PI*2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
  }

  class ParticleSystem {
    constructor() { this.particles = []; }
    spawn(p) { if (this.particles.length < MAX_PARTICLES) this.particles.push(p); }
    update(dt) {
      for (let i = this.particles.length - 1; i >= 0; i--) {
        const p = this.particles[i];
        p.update(dt);
        if (p.life <= 0) this.particles.splice(i,1);
      }
    }
    draw(ctx) {
      for (const p of this.particles) p.draw(ctx);
    }
  }

  const particles = new ParticleSystem();

  // Level & platforms
  class Platform {
    constructor(x,y,w,h) { this.x=x;this.y=y;this.w=w;this.h=h; }
    draw(ctx, camX) {
      // futuristic platform look
      ctx.save();
      ctx.translate(-camX,0);
      const grad = ctx.createLinearGradient(this.x, this.y, this.x+this.w, this.y+this.h);
      grad.addColorStop(0, 'rgba(0,240,255,0.06)');
      grad.addColorStop(1, 'rgba(139,92,246,0.04)');
      ctx.fillStyle = grad;
      // platform base
      ctx.fillRect(this.x, this.y, this.w, this.h);
      // glowing top line
      ctx.strokeStyle = 'rgba(0,240,255,0.16)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(this.x+4,this.y+1);
      ctx.lineTo(this.x+this.w-4,this.y+1);
      ctx.stroke();
      ctx.restore();
    }
  }

  class Level {
    constructor() {
      this.width = LEVEL_WIDTH;
      this.height = LEVEL_HEIGHT;
      this.platforms = [];
      this.createTrainingSector();
      // parallax background shapes
      this.bgShapes = [];
      for (let i=0;i<18;i++){
        this.bgShapes.push({x: Math.random()*this.width, y: Math.random()*DESIGN_HEIGHT, r: 20+Math.random()*60, speed: 10+Math.random()*40, col: `rgba(58,209,255,${0.04+Math.random()*0.08})`});
      }
    }
    createTrainingSector(){
      const groundH = 28;
      // starting platform
      this.platforms.push(new Platform(0, DESIGN_HEIGHT-groundH, 420, groundH));
      // flat ground extended
      this.platforms.push(new Platform(420, DESIGN_HEIGHT-groundH, 800, groundH));
      // small platform
      this.platforms.push(new Platform(380, DESIGN_HEIGHT-140, 110, 18));
      // medium platform
      this.platforms.push(new Platform(680, DESIGN_HEIGHT-220, 180, 18));
      // higher platform
      this.platforms.push(new Platform(980, DESIGN_HEIGHT-320, 140, 18));
      // gap and wall
      this.platforms.push(new Platform(1240, DESIGN_HEIGHT-groundH, 360, groundH));
      // ceiling (solid) - put at y=120 across part of level
      this.platforms.push(new Platform(520, 120, 420, 16));
    }
    drawBackground(ctx, camX, reducedMotion) {
      // dark gradient
      const g = ctx.createLinearGradient(0,0,0,DESIGN_HEIGHT);
      g.addColorStop(0,'#0b1020');
      g.addColorStop(1,'#0c1830');
      ctx.fillStyle = g;
      ctx.fillRect(0,0,DESIGN_WIDTH,DESIGN_HEIGHT);

      // parallax shapes
      for (const s of this.bgShapes) {
        const px = s.x - camX * (s.speed/200) ;
        ctx.fillStyle = s.col;
        ctx.beginPath();
        const ry = s.y;
        const r = s.r * 0.6;
        ctx.globalAlpha = 0.6;
        ctx.arc(px, ry, r, 0, Math.PI*2);
        ctx.fill();
        ctx.globalAlpha = 1;
      }

      // thin glowing lines
      ctx.save();
      ctx.globalAlpha = 0.12;
      ctx.strokeStyle = 'rgba(58,209,255,0.6)';
      ctx.lineWidth = 1;
      for (let i=0;i<8;i++){
        const y = 60 + i*80;
        ctx.beginPath();
        ctx.moveTo(-camX*0.2, y);
        ctx.lineTo(this.width - camX*0.2, y);
        ctx.stroke();
      }
      ctx.restore();
    }
    drawPlatforms(ctx, camX) {
      for (const p of this.platforms) p.draw(ctx, camX);
    }
  }

  // Player
  class Player {
    constructor(x,y){
      this.spawnX = x; this.spawnY = y;
      this.x = x; this.y = y;
      this.w = 36; this.h = 56; // collision box
      this.vx = 0; this.vy = 0;
      this.onGround = false;
      this.facing = 1; // 1 right, -1 left
      this.animTimer = 0;
      this.state = 'idle'; // idle, run, jump, fall, land
      this.landingTimer = 0;
    }
    reset(){
      this.x = this.spawnX; this.y = this.spawnY; this.vx = 0; this.vy = 0; this.onGround = false; this.state='idle';
    }
    physicsUpdate(dt, level){
      // Input
      const left = Input.left || Input.touchLeft;
      const right = Input.right || Input.touchRight;
      const jumpInput = Input.up || Input.touchJump;

      // horizontal accel
      let target = 0;
      if (left) target -= 1;
      if (right) target += 1;
      if (target !== 0) this.facing = target > 0 ? 1 : -1;

      // acceleration
      if (target !== 0) {
        this.vx += target * ACCEL * dt;
        // clamp
        this.vx = clamp(this.vx, -MAX_SPEED, MAX_SPEED);
      } else {
        // friction
        if (this.vx > 0) {
          this.vx = Math.max(0, this.vx - FRICTION*dt);
        } else if (this.vx < 0) {
          this.vx = Math.min(0, this.vx + FRICTION*dt);
        }
      }

      // apply gravity
      this.vy += GRAVITY * dt;

      // simple jump: only when onGround and jump pressed
      if (jumpInput && this.onGround) {
        this.vy = JUMP_V;
        this.onGround = false;
        this.state = 'jump';
        // jump particles
        for (let i=0;i<8;i++){
          const vx = (Math.random()-0.5)*140;
          const vy = -150 - Math.random()*120;
          particles.spawn(new Particle(this.x+this.w/2 + (Math.random()-0.5)*10, this.y+this.h, vx, vy, 3+Math.random()*2, 0.5+Math.random()*0.4, 'rgba(0,240,255,0.9)'));
        }
      }

      // integrate and collision
      const oldX = this.x, oldY = this.y;
      this.x += this.vx * dt;
      // horizontal collision
      for (const p of level.platforms) {
        if (rectIntersect(this.x, this.y, this.w, this.h, p.x, p.y, p.w, p.h)) {
          // moving right
          if (this.vx > 0) {
            this.x = p.x - this.w - 0.001;
            this.vx = 0;
          } else if (this.vx < 0) {
            this.x = p.x + p.w + 0.001;
            this.vx = 0;
          }
        }
      }

      // vertical
      this.y += this.vy * dt;
      this.onGround = false;
      for (const p of level.platforms) {
        if (rectIntersect(this.x, this.y, this.w, this.h, p.x, p.y, p.w, p.h)) {
          if (this.vy > 0) {
            // falling -> land on top
            this.y = p.y - this.h - 0.001;
            this.vy = 0;
            if (!this.onGround) {
              // landing
              this.onGround = true;
              this.state = 'land';
              this.landingTimer = 0.12;
              // landing particles
              for (let i=0;i<10;i++){
                const vx = (Math.random()-0.5)*260;
                const vy = -20 - Math.random()*40;
                particles.spawn(new Particle(this.x+this.w/2 + (Math.random()-0.5)*12, this.y+this.h, vx, vy, 3+Math.random()*2, 0.5+Math.random()*0.6, 'rgba(139,92,246,0.9)'));
              }
            }
          } else if (this.vy < 0) {
            // hitting ceiling
            this.y = p.y + p.h + 0.001;
            this.vy = 0;
          }
        }
      }

      // keep inside level bounds
      if (this.x < 0) { this.x = 0; this.vx = 0; }
      if (this.x + this.w > level.width) { this.x = level.width - this.w; this.vx = 0; }
      if (this.y > DESIGN_HEIGHT + 300) {
        // fell out of level -> respawn
        this.respawn();
      }

      // set state
      if (!this.onGround) {
        if (this.vy < 0) this.state = 'jump'; else this.state = 'fall';
      } else {
        if (Math.abs(this.vx) > 20) this.state = 'run'; else this.state = 'idle';
      }

      // landing timer
      if (this.landingTimer > 0) this.landingTimer -= dt;

      // occasional run particles
      if (this.state === 'run' && Math.random() < Math.min(0.08, Math.abs(this.vx)/MAX_SPEED * 0.08)) {
        const dir = this.facing;
        particles.spawn(new Particle(this.x + (dir>0?this.w-6:6), this.y+this.h-6, (Math.random()-0.5)*30, -30-Math.random()*40, 2+Math.random()*2, 0.45, 'rgba(0,240,255,0.6)'));
      }
    }

    respawn(){ this.x = this.spawnX; this.y = this.spawnY; this.vx = 0; this.vy = 0; }

    draw(ctx, camX, reducedMotion) {
      ctx.save();
      ctx.translate(-camX,0);
      // visual body center
      const px = this.x + this.w/2;
      const py = this.y + this.h/2;

      // bobbing while idle
      let bob = 0;
      if (this.state === 'idle') {
        if (!reducedMotion) bob = Math.sin(perf.now()/500) * 2;
      }
      // land squash
      let squash = 1;
      if (this.landingTimer > 0) squash = 0.88;

      ctx.translate(px, py + bob);
      ctx.scale(this.facing,1);
      ctx.scale(1, squash);

      // draw simple futuristic explorer (helmet, body, visor)
      // body
      ctx.fillStyle = '#0a1220';
      roundRect(ctx, -18, -28, 36, 56, 8);
      ctx.fill();

      // suit accent
      ctx.fillStyle = 'rgba(58,209,255,0.06)';
      ctx.fillRect(-18+6, -6, 26, 10);

      // helmet
      ctx.beginPath();
      ctx.fillStyle = '#07101a';
      ctx.ellipse(0, -20, 14, 12, 0, 0, Math.PI*2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(58,209,255,0.28)';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // visor
      const glow = ctx.createLinearGradient(-12,-26,12,-10);
      glow.addColorStop(0,'rgba(0,240,255,0.9)');
      glow.addColorStop(1,'rgba(139,92,246,0.9)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.moveTo(-10,-22);
      ctx.quadraticCurveTo(0,-30,10,-22);
      ctx.quadraticCurveTo(0,-14,-10,-22);
      ctx.fill();

      // small visor reflection
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      ctx.beginPath();
      ctx.ellipse(-4,-22,4,2, -0.4,0,Math.PI*2);
      ctx.fill();

      // glow outline
      ctx.strokeStyle = 'rgba(0,240,255,0.12)';
      ctx.lineWidth = 2;
      ctx.strokeRect(-20, -30, 40, 60);

      ctx.restore();

      // debug collision box (optional - off by default)
      // ctx.save(); ctx.strokeStyle='rgba(255,0,0,0.2)'; ctx.strokeRect(this.x-camX, this.y, this.w, this.h); ctx.restore();
    }
  }

  // utilities
  function rectIntersect(ax,ay,aw,ah, bx,by,bw,bh) {
    return ax < bx + bw && ax + aw > bx && ay < by + bh && ay + ah > by;
  }
  function roundRect(ctx, x, y, w, h, r) {
    const n = Math.min(r, w/2, h/2);
    ctx.beginPath();
    ctx.moveTo(x+n, y);
    ctx.arcTo(x+w, y, x+w, y+h, n);
    ctx.arcTo(x+w, y+h, x, y+h, n);
    ctx.arcTo(x, y+h, x, y, n);
    ctx.arcTo(x, y, x+w, y, n);
    ctx.closePath();
  }

  // Camera
  class Camera {
    constructor() { this.x = 0; }
    follow(dt, player, level) {
      // target camera so player is at 36% of screen width
      const targetX = player.x - DESIGN_WIDTH * 0.36 + player.w/2;
      // smooth
      const diff = targetX - this.x;
      this.x += diff * clamp(dt * 6, 0, 1);
      // bounds
      this.x = clamp(this.x, 0, level.width - DESIGN_WIDTH);
    }
  }

  // HUD (DOM)
  let hud = null;
  function createHUD(){
    hud = document.createElement('div');
    hud.className = 'hud';
    hud.style.position = 'fixed';
    hud.style.top = '14px';
    hud.style.left = '14px';
    hud.style.zIndex = 7;
    const leftPanel = document.createElement('div');
    leftPanel.className = 'panel glass';
    leftPanel.style.padding = '10px 14px';
    leftPanel.innerHTML = `<div style="font-weight:700;letter-spacing:1px">WORLD 1</div>`;

    const rightPanel = document.createElement('div');
    rightPanel.className = 'panel glass';
    rightPanel.style.position = 'fixed';
    rightPanel.style.right = '14px';
    rightPanel.style.top = '14px';
    rightPanel.style.padding = '10px 14px';
    rightPanel.style.zIndex = 7;
    rightPanel.innerHTML = `<div style="display:flex;gap:14px;align-items:center"><div style="font-weight:700">XP <span id=uiXP>0</span></div><div style="font-weight:700">♥ ♥ ♥</div></div>`;

    uiRoot.appendChild(leftPanel);
    uiRoot.appendChild(rightPanel);
  }

  // Pause overlay (create dynamically)
  let pauseOverlay = null;
  function createPauseOverlay(){
    pauseOverlay = document.createElement('div');
    pauseOverlay.className = 'overlay hidden';
    pauseOverlay.style.zIndex = 9;
    const ppanel = document.createElement('div');
    ppanel.className = 'overlay-panel glass';
    ppanel.style.textAlign = 'center';
    ppanel.style.padding = '22px';
    ppanel.innerHTML = `<h3>PAUSED</h3>`;
    const actions = document.createElement('div');
    actions.className = 'overlay-actions';
    actions.style.justifyContent = 'center';

    const resume = document.createElement('button'); resume.className='btn'; resume.textContent='RESUME';
    const restart = document.createElement('button'); restart.className='btn'; restart.textContent='RESTART';
    const mainMenu = document.createElement('button'); mainMenu.className='btn'; mainMenu.textContent='MAIN MENU';

    actions.appendChild(resume); actions.appendChild(restart); actions.appendChild(mainMenu);
    ppanel.appendChild(actions);
    pauseOverlay.appendChild(ppanel);
    uiRoot.appendChild(pauseOverlay);

    resume.addEventListener('click', () => { setPaused(false); });
    restart.addEventListener('click', () => { restartLevel(); setPaused(false); });
    mainMenu.addEventListener('click', () => { goToMenu(); setPaused(false); });
  }

  function setPaused(v){
    if (v) {
      gameState = State.PAUSED;
      pauseOverlay.classList.remove('hidden');
    } else {
      gameState = State.PLAYING;
      pauseOverlay.classList.add('hidden');
    }
  }
  function togglePause(){
    if (gameState === State.PLAYING) setPaused(true);
    else if (gameState === State.PAUSED) setPaused(false);
  }

  // Main game objects
  let level, player, camera;

  function initGameObjects(){
    level = new Level();
    // spawn point near start platform
    player = new Player(60, DESIGN_HEIGHT - 28 - 56 - 2);
    camera = new Camera();
  }

  // Game loop
  let last = performance.now();
  function loop(now) {
    requestAnimationFrame(loop);
    const dt = Math.min((now - last)/1000, 0.033); // cap delta for stability
    last = now;

    // Update only when not paused and in PLAYING
    if (gameState === State.PLAYING) {
      // handle inputs (touch mapping)
      Input.left = Input.left || Input.touchLeft;
      Input.right = Input.right || Input.touchRight;
      Input.up = Input.up || Input.touchJump;

      player.physicsUpdate(dt, level);
      camera.follow(dt, player, level);
      particles.update(dt);
    }

    // Draw everything
    render(reducedMotionEnabled());
  }

  function render(reducedMotion) {
    // clear in Level draw
    level.drawBackground(ctx, camera ? camera.x : 0, reducedMotion);

    // portal near title area when in menu or playing at start
    drawPortal(ctx, (camera?camera.x:0));

    // platforms
    level.drawPlatforms(ctx, camera ? camera.x : 0);

    // player
    if (player) player.draw(ctx, camera ? camera.x : 0, reducedMotion);

    // particles on top
    particles.draw(ctx);
  }

  // Portal drawing - subtle and not heavy
  let portalAngle = 0;
  function drawPortal(ctx, camX) {
    const cx = 520; // portal world x
    const cy = 160;
    const px = cx - (camX || 0);

    portalAngle += (reducedMotionEnabled() ? 0.01 : 0.016);

    ctx.save();
    ctx.translate(px, cy);

    // rings
    for (let i=0;i<4;i++){
      const r = 60 + i*18;
      ctx.beginPath();
      ctx.lineWidth = 2 + i*0.6;
      ctx.strokeStyle = `rgba(0,240,255,${0.06 + i*0.05})`;
      ctx.globalCompositeOperation = 'lighter';
      ctx.setLineDash([6, 10 - i*2]);
      ctx.lineDashOffset = -portalAngle * (i+1) * 4;
      ctx.beginPath();
      ctx.arc(0,0,r, 0+portalAngle*(i+0.2), Math.PI*2 + portalAngle*(i+0.2));
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // rotated triangle
    ctx.save();
    ctx.rotate(portalAngle*0.6);
    ctx.strokeStyle='rgba(139,92,246,0.12)'; ctx.lineWidth=1.6;
    polygon(ctx, 0,0,36,3);
    ctx.restore();

    // small central glow
    const g = ctx.createRadialGradient(0,0,6,0,0,48);
    g.addColorStop(0,'rgba(58,209,255,0.22)');
    g.addColorStop(1,'rgba(139,92,246,0.02)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(0,0,46,0,Math.PI*2); ctx.fill();

    ctx.restore();
    ctx.globalCompositeOperation = 'source-over';
  }
  function polygon(ctx,x,y,r,n){
    ctx.beginPath();
    for (let i=0;i<n;i++){
      const a = i/n*Math.PI*2;
      const px = x + Math.cos(a)*r; const py = y + Math.sin(a)*r;
      if (i===0) ctx.moveTo(px,py); else ctx.lineTo(px,py);
    }
    ctx.closePath(); ctx.stroke();
  }

  function reducedMotionEnabled(){
    try { return localStorage.getItem('gj_reduced') === '1' || reducedToggle && reducedToggle.checked; } catch(e){ return false; }
  }

  // Menu -> Play transition
  function startPlaying() {
    // fade menu out gracefully
    const menuPanel = document.getElementById('menu');
    menuPanel.style.transition = 'opacity 420ms ease, transform 420ms ease';
    menuPanel.style.opacity = '0';
    menuPanel.style.transform = 'translateY(10px) scale(0.995)';

    // hide title block slightly
    titleEl.style.transition = 'opacity 420ms ease, transform 420ms ease';
    subtitleEl.style.transition = 'opacity 420ms ease, transform 420ms ease';
    titleEl.style.opacity = '0'; subtitleEl.style.opacity = '0';

    setTimeout(() => {
      // initialize game objects and HUD
      initGameObjects();
      createHUD();
      createPauseOverlay();
      if ('ontouchstart' in window) createTouchControls();
      gameState = State.PLAYING;
    }, 420);
  }

  function restartLevel(){
    if (player) player.reset();
    particles.particles.length = 0;
    camera.x = 0;
  }

  function goToMenu(){
    // remove HUD/pause/touch controls
    if (hud) hud.remove();
    if (pauseOverlay) pauseOverlay.remove();
    if (touchControlsEl) touchControlsEl.remove();
    // show menu
    const menuPanel = document.getElementById('menu');
    menuPanel.style.opacity = '1';
    menuPanel.style.transform = '';
    titleEl.style.opacity = '1'; subtitleEl.style.opacity = '1';
    gameState = State.MENU;
  }

  // Wire UI buttons
  function setupUI() {
    // Play
    playBtn.addEventListener('click', (e) => {
      // start playing
      startPlaying();
    });

    // How To Play overlay - existing overlay toggles
    howtoBtn.addEventListener('click', () => { overlayHow.classList.remove('hidden'); gameState = State.HOWTO; });
    settingsBtn.addEventListener('click', () => { overlaySettings.classList.remove('hidden'); gameState = State.SETTINGS; });

    // Back buttons inside overlays
    document.querySelectorAll('[data-action="back"]').forEach(b => {
      b.addEventListener('click', () => {
        overlayHow.classList.add('hidden');
        overlaySettings.classList.add('hidden');
        playComing.classList.add('hidden');
        // if in menu originally, revert to menu state
        if (gameState === State.HOWTO || gameState === State.SETTINGS) gameState = State.MENU;
      });
    });

    // The playComing overlay is not used now; the Play button starts game.

    // Settings toggles -> persist
    try {
      const sfx = localStorage.getItem('gj_sfx');
      const mus = localStorage.getItem('gj_music');
      const rm = localStorage.getItem('gj_reduced');
      if (sfxToggle) sfxToggle.checked = sfx === null ? true : sfx === '1';
      if (musicToggle) musicToggle.checked = mus === null ? true : mus === '1';
      if (reducedToggle) reducedToggle.checked = rm === '1';
    } catch (e) {}

    if (sfxToggle) sfxToggle.addEventListener('change', () => { localStorage.setItem('gj_sfx', sfxToggle.checked ? '1' : '0'); });
    if (musicToggle) musicToggle.addEventListener('change', () => { localStorage.setItem('gj_music', musicToggle.checked ? '1' : '0'); });
    if (reducedToggle) reducedToggle.addEventListener('change', () => { localStorage.setItem('gj_reduced', reducedToggle.checked ? '1' : '0'); });

    // initial title animation
    requestAnimationFrame(() => {
      titleEl.style.transition = 'opacity 900ms ease, transform 900ms cubic-bezier(.2,.9,.3,1)';
      titleEl.style.opacity = '1';
      titleEl.style.transform = 'translateY(0)';
    });
    setTimeout(()=>{
      subtitleEl.style.transition='opacity 600ms ease, transform 600ms ease'; subtitleEl.style.opacity=1; subtitleEl.style.transform='translateY(0)';
    }, 220);
  }

  // init
  function init(){
    resizeCanvas();
    setupKeyboard();
    setupUI();

    // create a minimal level so menu can still render background
    level = new Level();

    // start loop
    last = performance.now();
    requestAnimationFrame(loop);
  }

  // Start
  init();

})();
