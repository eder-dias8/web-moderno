(() => {
  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");
  const W = canvas.width;
  const H = canvas.height;
  const HORIZON = H * 0.35;

  const scoreEl = document.getElementById("score");
  const dayEl = document.getElementById("day");
  const quotaEl = document.getElementById("quota");
  const speedEl = document.getElementById("speed");
  const messageEl = document.getElementById("message");
  const messageTextEl = document.getElementById("messageText");
  const startBtn = document.getElementById("startBtn");

  // Palettes cycle like the original cartridge's day/dusk/night/snow/fog stages.
  const PALETTES = [
    { name: "Dia", sky: "#5b9bd5", grass: "#2f8f3a", grassAlt: "#277c31", road: "#4a4a4a", line: "#ffffff" },
    { name: "Entardecer", sky: "#e08a3c", grass: "#6b5230", grassAlt: "#5c4527", road: "#454045", line: "#ffe08a" },
    { name: "Noite", sky: "#0d1230", grass: "#111a1c", grassAlt: "#0c1416", road: "#2a2a30", line: "#dcdcdc" },
    { name: "Neve", sky: "#c9d9e6", grass: "#f0f4f8", grassAlt: "#dbe6ee", road: "#8b93a0", line: "#333333" },
    { name: "Neblina", sky: "#9aa0a8", grass: "#4a5a4a", grassAlt: "#3f4e3f", road: "#6a6a6e", line: "#eeeeee" },
  ];

  const state = {
    running: false,
    curve: 0,
    curveTarget: 0,
    curveTimer: 0,
    trackOffset: 0,
    playerX: 0, // -1 (left edge) .. 1 (right edge), relative to road center
    playerSteer: 0,
    speed: 0,
    maxSpeed: 5.2,
    score: 0,
    day: 1,
    quota: 8,
    passedThisDay: 0,
    distanceThisDay: 0,
    dayLength: 7000,
    bumpCooldown: 0,
    paletteIndex: 0,
    cars: [],
    spawnTimer: 0,
    keys: {},
  };

  function resetGame() {
    state.curve = 0;
    state.curveTarget = 0;
    state.curveTimer = 0;
    state.trackOffset = 0;
    state.playerX = 0;
    state.playerSteer = 0;
    state.speed = 1.2;
    state.score = 0;
    state.day = 1;
    state.quota = 8;
    state.passedThisDay = 0;
    state.distanceThisDay = 0;
    state.dayLength = 7000;
    state.bumpCooldown = 0;
    state.paletteIndex = 0;
    state.cars = [];
    state.spawnTimer = 0;
    updateHud();
  }

  function updateHud() {
    scoreEl.textContent = state.score;
    dayEl.textContent = state.day;
    quotaEl.textContent = state.quota;
    speedEl.textContent = Math.round(state.speed * 30);
  }

  function roadHalfWidthAt(z) {
    // z: 0 (horizon, far) .. 1 (bottom, near player)
    const minHalf = 20;
    const maxHalf = W * 0.42;
    return minHalf + (maxHalf - minHalf) * Math.pow(z, 1.6);
  }

  function roadCenterAt(z) {
    // Curve bends more sharply the closer to the player (bigger perspective lever).
    return W / 2 + state.curve * Math.pow(1 - z, 2) * (W * 0.55);
  }

  function screenYAt(z) {
    return HORIZON + (H - HORIZON) * Math.pow(z, 1.5);
  }

  function spawnCar() {
    const lane = (Math.floor(Math.random() * 3) - 1) * 0.55 + (Math.random() * 0.3 - 0.15);
    state.cars.push({
      z: 0.02,
      x: lane,
      passed: false,
      color: ["#c0392b", "#2980b9", "#f39c12", "#8e44ad", "#16a085"][Math.floor(Math.random() * 5)],
    });
  }

  function update(dt) {
    if (!state.running) return;

    // Steering input
    const steerAccel = 0.09;
    if (state.keys.ArrowLeft) state.playerSteer -= steerAccel;
    else if (state.keys.ArrowRight) state.playerSteer += steerAccel;
    else state.playerSteer *= 0.85;
    state.playerSteer = Math.max(-1, Math.min(1, state.playerSteer));

    // Speed input
    if (state.keys.ArrowUp) state.speed += 0.05;
    else if (state.keys.ArrowDown) state.speed -= 0.12;
    else state.speed -= 0.015;
    state.speed = Math.max(0.6, Math.min(state.maxSpeed, state.speed));

    if (state.bumpCooldown > 0) {
      state.bumpCooldown -= dt;
      state.speed = Math.min(state.speed, 1.0);
    }

    // Curve drift: the road pulls the car sideways relative to screen unless corrected
    state.playerX += state.playerSteer * 0.02 * (state.speed / state.maxSpeed + 0.3);
    state.playerX -= state.curve * 0.01 * (state.speed / state.maxSpeed);

    // Off-road penalty
    if (state.playerX < -1.05 || state.playerX > 1.05) {
      state.speed = Math.max(0.6, state.speed - 0.06);
    }
    state.playerX = Math.max(-1.3, Math.min(1.3, state.playerX));

    // Curve evolution
    state.curveTimer -= dt;
    if (state.curveTimer <= 0) {
      state.curveTarget = (Math.random() * 2 - 1) * (0.4 + Math.min(0.5, state.day * 0.03));
      state.curveTimer = 2500 + Math.random() * 2000;
    }
    state.curve += (state.curveTarget - state.curve) * 0.001 * dt;

    state.trackOffset = (state.trackOffset + state.speed * dt * 0.05) % 40;
    state.distanceThisDay += state.speed * dt * 0.05;

    // Spawn opponents
    state.spawnTimer -= dt;
    const spawnInterval = Math.max(500, 1400 - state.day * 60);
    if (state.spawnTimer <= 0) {
      spawnCar();
      state.spawnTimer = spawnInterval;
    }

    // Move opponents & collisions
    const zSpeed = state.speed * dt * 0.00005;
    for (const car of state.cars) {
      car.z += zSpeed;
      if (!car.passed && car.z > 0.93 && car.z < 1.05) {
        const dx = Math.abs(car.x - state.playerX);
        if (dx < 0.24) {
          // collision (bump): shove the player sideways so it can't get wedged
          // against the same oncoming car frame after frame.
          if (state.bumpCooldown <= 0) {
            state.bumpCooldown = 900;
            state.speed = 0.7;
            const shoveDir = state.playerX >= car.x ? 1 : -1;
            state.playerX = Math.max(-1.3, Math.min(1.3, state.playerX + shoveDir * 0.35));
          }
        } else if (car.z > 1.0) {
          car.passed = true;
          state.score += 1;
          state.passedThisDay += 1;
        }
      }
    }
    state.cars = state.cars.filter((c) => c.z < 1.15);

    // Day progression
    if (state.distanceThisDay >= state.dayLength) {
      if (state.passedThisDay >= state.quota) {
        state.day += 1;
        state.quota += 4 + Math.floor(state.day / 3);
        state.passedThisDay = 0;
        state.distanceThisDay = 0;
        state.dayLength = 7000 + state.day * 300;
        state.paletteIndex = (state.paletteIndex + 1) % PALETTES.length;
      } else {
        gameOver(`Fim de jogo!\nVocê ultrapassou ${state.score} carros\nno total, mas não bateu a meta\ndo dia ${state.day}.`);
        return;
      }
    }

    updateHud();
  }

  function gameOver(text) {
    state.running = false;
    messageTextEl.textContent = text;
    startBtn.textContent = "Jogar novamente";
    messageEl.classList.remove("hidden");
  }

  function draw() {
    const pal = PALETTES[state.paletteIndex];

    // sky
    ctx.fillStyle = pal.sky;
    ctx.fillRect(0, 0, W, HORIZON);

    // grass background
    ctx.fillStyle = pal.grass;
    ctx.fillRect(0, HORIZON, W, H - HORIZON);

    // road drawn as horizontal strips from horizon to bottom (pseudo-3D + curve)
    const STRIPS = 80;
    for (let i = 0; i < STRIPS; i++) {
      const z0 = i / STRIPS;
      const z1 = (i + 1) / STRIPS;
      const y0 = screenYAt(z0);
      const y1 = screenYAt(z1);
      const half0 = roadHalfWidthAt(z0);
      const half1 = roadHalfWidthAt(z1);
      const cx0 = roadCenterAt(z0);
      const cx1 = roadCenterAt(z1);

      ctx.fillStyle = pal.road;
      ctx.beginPath();
      ctx.moveTo(cx0 - half0, y0);
      ctx.lineTo(cx0 + half0, y0);
      ctx.lineTo(cx1 + half1, y1);
      ctx.lineTo(cx1 - half1, y1);
      ctx.closePath();
      ctx.fill();

      // alternating grass strip color for a subtle scroll feel on the sides
      const stripPhase = Math.floor((z1 * 400 + state.trackOffset) / 20) % 2;
      ctx.fillStyle = stripPhase === 0 ? pal.grass : pal.grassAlt;
      ctx.beginPath();
      ctx.moveTo(0, y0);
      ctx.lineTo(cx0 - half0, y0);
      ctx.lineTo(cx1 - half1, y1);
      ctx.lineTo(0, y1);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(cx0 + half0, y0);
      ctx.lineTo(W, y0);
      ctx.lineTo(W, y1);
      ctx.lineTo(cx1 + half1, y1);
      ctx.closePath();
      ctx.fill();

      // center dashed line
      const dashPhase = Math.floor((z1 * 400 + state.trackOffset) / 20) % 2;
      if (dashPhase === 0) {
        const lineW0 = half0 * 0.04;
        const lineW1 = half1 * 0.04;
        ctx.fillStyle = pal.line;
        ctx.beginPath();
        ctx.moveTo(cx0 - lineW0, y0);
        ctx.lineTo(cx0 + lineW0, y0);
        ctx.lineTo(cx1 + lineW1, y1);
        ctx.lineTo(cx1 - lineW1, y1);
        ctx.closePath();
        ctx.fill();
      }
    }

    // opponent cars, farthest first
    const sorted = [...state.cars].sort((a, b) => a.z - b.z);
    for (const car of sorted) {
      if (car.z > 1.05) continue;
      const y = screenYAt(car.z);
      const half = roadHalfWidthAt(car.z);
      const cx = roadCenterAt(car.z) + car.x * half;
      const carW = Math.max(6, half * 0.5);
      const carH = carW * 0.6;
      drawCarSprite(cx, y, carW, carH, car.color);
    }

    // player car (fixed near bottom)
    const pz = 0.97;
    const py = screenYAt(pz) - 6;
    const phalf = roadHalfWidthAt(pz);
    const px = roadCenterAt(pz) + state.playerX * phalf * 0.6;
    const pw = phalf * 0.55;
    const ph = pw * 0.65;
    const flash = state.bumpCooldown > 0 && Math.floor(state.bumpCooldown / 100) % 2 === 0;
    drawCarSprite(px, py, pw, ph, flash ? "#ffffff" : "#ffd400", true);
  }

  function drawCarSprite(cx, cy, w, h, color, isPlayer = false) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.fillStyle = color;
    roundRect(ctx, -w / 2, -h, w, h, Math.max(2, w * 0.15));
    ctx.fill();
    ctx.fillStyle = "rgba(0,0,0,0.35)";
    roundRect(ctx, -w / 2, -h * 0.55, w, h * 0.35, Math.max(1, w * 0.1));
    ctx.fill();
    if (isPlayer) {
      ctx.fillStyle = "#c0392b";
      ctx.fillRect(-w / 2, -h, w, h * 0.18);
    }
    ctx.restore();
  }

  function roundRect(c, x, y, w, h, r) {
    c.beginPath();
    c.moveTo(x + r, y);
    c.arcTo(x + w, y, x + w, y + h, r);
    c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r);
    c.arcTo(x, y, x + w, y, r);
    c.closePath();
  }

  let lastTime = 0;
  function loop(t) {
    const dt = Math.min(50, t - lastTime || 16);
    lastTime = t;
    update(dt);
    draw();
    requestAnimationFrame(loop);
  }

  window.addEventListener("keydown", (e) => {
    if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.key)) {
      e.preventDefault();
    }
    state.keys[e.key] = true;
    if (e.key === "p" || e.key === "P") {
      state.running = !state.running;
    }
  });
  window.addEventListener("keyup", (e) => {
    state.keys[e.key] = false;
  });

  startBtn.addEventListener("click", () => {
    resetGame();
    messageEl.classList.add("hidden");
    state.running = true;
  });

  updateHud();
  draw();
  requestAnimationFrame(loop);
})();
