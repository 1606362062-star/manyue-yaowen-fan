
(function () {
  var stage = document.getElementById('puzzleStage');
  if (!stage) return;
  var board = document.getElementById('puzzleBoard');
  var movesEl = document.getElementById('puzzleMoves');
  var timeEl = document.getElementById('puzzleTime');
  var doneEl = document.getElementById('puzzleDone');
  var doneMeta = document.getElementById('puzzleDoneMeta');
  var peekEl = document.getElementById('puzzlePeek');
  var peekBtn = document.getElementById('puzzlePeekBtn');
  var shuffleBtn = document.getElementById('puzzleShuffle');
  var againBtn = document.getElementById('puzzleAgain');
  var noteEl = document.getElementById('puzzlePhotoNote');
  var photoBtns = Array.prototype.slice.call(document.querySelectorAll('[data-puzzle-photo]'));
  var uploadBtn = document.getElementById('puzzleUploadBtn');
  var uploadInput = document.getElementById('puzzleUploadInput');
  var customBtn = document.getElementById('puzzleCustomPhoto');
  var customThumb = document.getElementById('puzzleCustomThumb');
  var PHOTOS = [
    { src: './assets/puzzle-helmet.webp', label: '银色头盔' },
    { src: './assets/puzzle-rest.webp', label: '小憩' },
    { src: './assets/puzzle-knit.webp', label: '白毛衣' }
  ];
  var SIZE = 3;
  var BLANK = SIZE * SIZE - 1;
  var order = [];
  var blankSlot = BLANK;
  var photo = 0;
  var moves = 0;
  var startAt = 0;
  var timer = null;
  var solved = false;
  var tiles = [];
  var blankEl = null;
  var customIndex = -1;

  function solvedOrder() {
    var list = [];
    for (var i = 0; i < SIZE * SIZE; i++) list.push(i);
    return list;
  }
  function isSolved() {
    for (var i = 0; i < SIZE * SIZE; i++) if (order[i] !== i) return false;
    return true;
  }
  function rowOf(slot) { return Math.floor(slot / SIZE); }
  function colOf(slot) { return slot % SIZE; }
  function adjacent(a, b) {
    return Math.abs(rowOf(a) - rowOf(b)) + Math.abs(colOf(a) - colOf(b)) === 1;
  }
  function neighbors(slot) {
    var out = [];
    var r = rowOf(slot), c = colOf(slot);
    if (r > 0) out.push(slot - SIZE);
    if (r < SIZE - 1) out.push(slot + SIZE);
    if (c > 0) out.push(slot - 1);
    if (c < SIZE - 1) out.push(slot + 1);
    return out;
  }
  function swap(a, b) {
    var tmp = order[a];
    order[a] = order[b];
    order[b] = tmp;
  }
  function fmtClock(sec) {
    var m = Math.floor(sec / 60);
    var s = sec % 60;
    return (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s;
  }
  function elapsed() {
    return startAt ? Math.floor((Date.now() - startAt) / 1000) : 0;
  }
  function stopTimer() {
    if (timer) { clearInterval(timer); timer = null; }
  }
  function startTimer() {
    if (timer || solved) return;
    startAt = Date.now();
    timer = setInterval(function () {
      timeEl.textContent = fmtClock(elapsed());
    }, 500);
  }
  function paintTiles() {
    for (var slot = 0; slot < SIZE * SIZE; slot++) {
      var tile = order[slot];
      var el = tile === BLANK ? blankEl : tiles[tile];
      if (!el) continue;
      el.style.transform = 'translate(' + (colOf(slot) * 100) + '%,' + (rowOf(slot) * 100) + '%)';
    }
  }
  function paintPhoto() {
    stage.style.setProperty('--pz-photo', 'url("' + PHOTOS[photo].src + '")');
    if (noteEl) noteEl.textContent = PHOTOS[photo].label;
    photoBtns.forEach(function (btn, i) {
      var on = i === photo;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    if (customBtn) {
      var customOn = customIndex >= 0 && photo === customIndex;
      customBtn.classList.toggle('is-active', customOn);
      customBtn.setAttribute('aria-pressed', customOn ? 'true' : 'false');
    }
  }
  function buildTiles() {
    board.innerHTML = '';
    tiles = [];
    blankEl = document.createElement('div');
    blankEl.className = 'puzzle-blank';
    blankEl.setAttribute('aria-hidden', 'true');
    board.appendChild(blankEl);
    for (var t = 0; t < BLANK; t++) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'puzzle-tile';
      b.setAttribute('data-tile', String(t));
      b.setAttribute('aria-label', '拼块 ' + (t + 1));
      b.style.backgroundPosition = (colOf(t) * 50) + '% ' + (rowOf(t) * 50) + '%';
      b.addEventListener('click', onTile);
      board.appendChild(b);
      tiles[t] = b;
    }
  }
  function resetStats() {
    stopTimer();
    moves = 0;
    startAt = 0;
    if (movesEl) movesEl.textContent = '0';
    if (timeEl) timeEl.textContent = '00:00';
    doneEl.hidden = true;
    solved = false;
  }
  function shuffle() {
    order = solvedOrder();
    blankSlot = BLANK;
    var prev = -1;
    do {
      for (var i = 0; i < 90; i++) {
        var options = neighbors(blankSlot).filter(function (slot) { return slot !== prev; });
        var next = options[Math.floor(Math.random() * options.length)];
        var from = blankSlot;
        swap(from, next);
        prev = from;
        blankSlot = next;
      }
    } while (isSolved());
    resetStats();
    paintTiles();
  }
  function newGame() {
    if (stage.classList.contains('is-peek')) setPeek(false);
    shuffle();
  }
  function onTile() {
    if (solved) return;
    var tile = Number(this.getAttribute('data-tile'));
    var slot = order.indexOf(tile);
    if (!adjacent(slot, blankSlot)) return;
    swap(slot, blankSlot);
    blankSlot = slot;
    moves++;
    if (movesEl) movesEl.textContent = String(moves);
    startTimer();
    paintTiles();
    if (isSolved()) {
      solved = true;
      stopTimer();
      var sec = elapsed();
      if (timeEl) timeEl.textContent = fmtClock(sec);
      if (doneMeta) doneMeta.textContent = moves + ' 步 · ' + fmtClock(sec);
      doneEl.hidden = false;
    }
  }
  function setPeek(on) {
    stage.classList.toggle('is-peek', on);
    peekBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
    peekBtn.textContent = on ? '收起原图' : '看原图';
  }
  photoBtns.forEach(function (btn) {
    btn.addEventListener('click', function () {
      var next = Number(btn.getAttribute('data-puzzle-photo'));
      if (next === photo) return;
      photo = next;
      paintPhoto();
      newGame();
    });
  });
  if (customBtn) {
    customBtn.addEventListener('click', function () {
      if (customIndex < 0 || photo === customIndex) return;
      photo = customIndex;
      paintPhoto();
      newGame();
    });
  }
  if (uploadBtn && uploadInput) {
    uploadBtn.addEventListener('click', function () {
      uploadInput.click();
    });
    uploadInput.addEventListener('change', function () {
      var file = uploadInput.files && uploadInput.files[0];
      uploadInput.value = '';
      if (!file) return;
      if (!/^image\//.test(file.type || '')) {
        if (noteEl) noteEl.textContent = '请选择图片文件（JPG/PNG）';
        return;
      }
      if (file.size > 15 * 1024 * 1024) {
        if (noteEl) noteEl.textContent = '图片超过 15MB，请换一张小一点的';
        return;
      }
      var reader = new FileReader();
      reader.onload = function () {
        var img = new Image();
        img.onload = function () {
          var canvas = document.createElement('canvas');
          var targetW = 600;
          var targetH = 900;
          canvas.width = targetW;
          canvas.height = targetH;
          var ctx = canvas.getContext('2d');
          if (!ctx) {
            if (noteEl) noteEl.textContent = '图片处理失败';
            return;
          }
          var iw = img.naturalWidth || img.width;
          var ih = img.naturalHeight || img.height;
          if (!iw || !ih) {
            if (noteEl) noteEl.textContent = '图片尺寸读取失败';
            return;
          }
          var scale = Math.max(targetW / iw, targetH / ih);
          var sw = targetW / scale;
          var sh = targetH / scale;
          var sx = (iw - sw) / 2;
          var sy = (ih - sh) / 2;
          ctx.fillStyle = '#fff';
          ctx.fillRect(0, 0, targetW, targetH);
          ctx.drawImage(img, sx, sy, sw, sh, 0, 0, targetW, targetH);
          var dataUrl;
          try {
            dataUrl = canvas.toDataURL('image/jpeg', 0.9);
          } catch (e) {
            if (noteEl) noteEl.textContent = '图片读取失败，换一张试试';
            return;
          }
          if (customIndex < 0) {
            customIndex = PHOTOS.length;
            PHOTOS.push({ src: dataUrl, label: '我的图片' });
          } else {
            PHOTOS[customIndex] = { src: dataUrl, label: '我的图片' };
          }
          if (customThumb) customThumb.src = dataUrl;
          if (customBtn) customBtn.hidden = false;
          photo = customIndex;
          setPeek(false);
          paintPhoto();
          newGame();
        };
        img.onerror = function () {
          if (noteEl) noteEl.textContent = '这张图片无法读取，换 JPG/PNG 试试';
        };
        img.src = reader.result;
      };
      reader.onerror = function () {
        if (noteEl) noteEl.textContent = '图片读取失败';
      };
      reader.readAsDataURL(file);
    });
  }
  peekBtn.addEventListener('click', function () {
    setPeek(!stage.classList.contains('is-peek'));
  });
  shuffleBtn.addEventListener('click', newGame);
  againBtn.addEventListener('click', newGame);

  buildTiles();
  paintPhoto();
  shuffle();
})();
