(function () {
  'use strict';

  var PAGE_TITLE = '돌보고';
  var SEVERITY_LABEL = { minor: '경미', moderate: '보통', severe: '심각' };
  var STATUS_LABEL = { pending: '대기', approved: '승인', rejected: '반려', deleted: '삭제됨' };
  var LOCATION_LIST = ['1동 파손존', '3동앞 파손존'];
  var REPORTER_LIST = ['JS', 'HS', 'SH', 'JH', 'BK', 'HM', 'DJ'];

  var state = [];
  var filter = 'all';
  var statusFilter = 'all';
  var reflectedFilter = 'all';
  var itemFilter = '';
  var pendingDeleteId = null;
  var pendingPhoto = null;
  var loading = true;
  var loadError = false;
  var saving = false;
  var adminKey = null;
  try { adminKey = localStorage.getItem('dolbogo_admin_key') || null; } catch (e) {}
  var selectedItemName = null;
  var ITEMS = (typeof ITEM_LIST !== 'undefined') ? ITEM_LIST : [];
  var summaryExpanded = false;
  try { summaryExpanded = localStorage.getItem('dolbogo_summary_expanded') === '1'; } catch (e) {}

  function isAdmin() { return !!adminKey; }

  function escapeHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function todayStr() {
    var d = new Date();
    var pad = function (n) { return String(n).length < 2 ? '0' + n : '' + n; };
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }

  function fmtEventDate(s) {
    if (!s || typeof s !== 'string') return '';
    var parts = s.split('-');
    if (parts.length !== 3) return s;
    return parts[1] + '/' + parts[2];
  }

  function fmtDate(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return iso;
    var pad = function (n) { return String(n).length < 2 ? '0' + n : '' + n; };
    return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }

  function counts() {
    var c = { all: state.length, minor: 0, moderate: 0, severe: 0 };
    state.forEach(function (r) { if (c[r.severity] !== undefined) c[r.severity]++; });
    return c;
  }

  function statusCounts() {
    var c = { all: state.length, pending: 0, approved: 0, rejected: 0 };
    state.forEach(function (r) { var s = r.status || 'pending'; if (c[s] !== undefined) c[s]++; });
    return c;
  }

  function reflectedCounts() {
    var c = { all: state.length, reflected: 0, unreflected: 0 };
    state.forEach(function (r) { if (r.reflected) c.reflected++; else c.unreflected++; });
    return c;
  }

  function itemSummary() {
    var map = {};
    var order = [];
    state.forEach(function (r) {
      var name = (r.item || '').trim();
      if (!name) return;
      if (!map[name]) { map[name] = { item: name, count: 0, qty: 0 }; order.push(name); }
      map[name].count += 1;
      map[name].qty += Number(r.qty) > 0 ? Number(r.qty) : 1;
    });
    return order.map(function (n) { return map[n]; }).sort(function (a, b) { return b.qty - a.qty; });
  }

  function visibleRecords() {
    var list = state.slice().sort(function (a, b) { return (b.ts || '').localeCompare(a.ts || ''); });
    if (filter !== 'all') list = list.filter(function (r) { return r.severity === filter; });
    if (statusFilter !== 'all') list = list.filter(function (r) { return (r.status || 'pending') === statusFilter; });
    if (reflectedFilter === 'reflected') list = list.filter(function (r) { return !!r.reflected; });
    if (reflectedFilter === 'unreflected') list = list.filter(function (r) { return !r.reflected; });
    if (itemFilter) list = list.filter(function (r) { return r.item === itemFilter; });
    return list;
  }

  function renderApp() {
    var c = counts();
    var banner = '';
    if (loadError) {
      banner = '<div class="banner banner-danger">서버에 연결할 수 없습니다. 새로고침해 주세요.</div>';
    }

    var exportBtn = isAdmin() ? '<button type="button" class="btn-admin" id="btn-export-xlsx">엑셀 다운로드</button>' : '';

    var header = ''
      + '<header class="hdr">'
      + '<div class="hdr-top"><h1 class="title">' + PAGE_TITLE + '</h1><span class="subtitle">현장 파손&middot;불량 기록</span>'
      + exportBtn
      + '<button type="button" class="btn-admin' + (isAdmin() ? ' is-admin' : '') + '" id="btn-admin-toggle">' + (isAdmin() ? '관리자' : '관리자 로그인') + '</button>'
      + '</div>'
      + '<div class="summary">'
      + '<div class="stat"><span class="stat-num">' + c.all + '</span><span class="stat-label">전체</span></div>'
      + '<div class="stat stat-severe"><span class="stat-num">' + c.severe + '</span><span class="stat-label">심각</span></div>'
      + '</div>'
      + '</header>';

    var filters = '<div class="filters" role="tablist" aria-label="심각도 필터">'
      + filterChip('all', '전체', c.all)
      + filterChip('minor', '경미', c.minor)
      + filterChip('moderate', '보통', c.moderate)
      + filterChip('severe', '심각', c.severe)
      + '</div>';

    var sc = statusCounts();
    var statusFilters = '<div class="filters" role="tablist" aria-label="상태 필터">'
      + statusChip('all', '전체', sc.all)
      + statusChip('pending', '대기', sc.pending)
      + statusChip('approved', '승인', sc.approved)
      + statusChip('rejected', '반려', sc.rejected)
      + '</div>';

    var rc = reflectedCounts();
    var reflectedFilters = '<div class="filters" role="tablist" aria-label="반영 필터">'
      + reflectedChip('all', '전체', rc.all)
      + reflectedChip('reflected', '반영', rc.reflected)
      + reflectedChip('unreflected', '미반영', rc.unreflected)
      + '</div>';

    var itemFilterRow = renderItemFilterField();

    var addBtn = '<button type="button" class="btn-add" id="btn-open-form">+ 새 기록 추가</button>';
    var form = renderForm();
    var summary = loading ? '' : renderItemSummary();
    var list = '<div class="list" id="records-list">' + (loading ? '<div class="empty">불러오는 중…</div>' : renderListInner()) + '</div>';
    var toast = '<div class="toast" id="toast" hidden></div>';

    return banner + header + filters + statusFilters + reflectedFilters + itemFilterRow + addBtn + form + summary + list + toast;
  }

  function filterChip(key, label, count) {
    return '<button type="button" class="chip' + (filter === key ? ' active' : '') + '" data-filter="' + key + '">' + label + ' <span class="chip-count">' + count + '</span></button>';
  }

  function statusChip(key, label, count) {
    return '<button type="button" class="chip' + (statusFilter === key ? ' active' : '') + '" data-status-filter="' + key + '">' + label + ' <span class="chip-count">' + count + '</span></button>';
  }

  function reflectedChip(key, label, count) {
    return '<button type="button" class="chip' + (reflectedFilter === key ? ' active' : '') + '" data-reflected-filter="' + key + '">' + label + ' <span class="chip-count">' + count + '</span></button>';
  }

  function renderForm() {
    return ''
      + '<div class="panel" id="add-panel" hidden>'
      + '<form id="add-form">'
      + '<div class="field"><label for="f-item-search">품목 검색</label>'
      + '<input type="text" id="f-item-search" placeholder="품목명 또는 코드로 검색" autocomplete="off" value="' + (selectedItemName ? escapeHtml(selectedItemName) : '') + '">'
      + '<div class="item-suggestions" id="item-suggestions" hidden></div>'
      + (selectedItemName ? '<div class="selected-item-chip">선택됨: <b>' + escapeHtml(selectedItemName) + '</b> <button type="button" id="btn-clear-item">변경</button></div>' : '')
      + '</div>'
      + '<div class="field"><label for="f-qty">수량 (파손 개수)</label>'
      + '<input type="text" inputmode="numeric" id="f-qty" placeholder="1" value="1" autocomplete="off"></div>'
      + '<div class="field"><label for="f-date">파손 발생일</label>'
      + '<input type="date" id="f-date" value="' + todayStr() + '"></div>'
      + '<div class="field"><label for="f-location">이동 위치</label>'
      + '<select id="f-location"><option value="">선택</option>'
      + LOCATION_LIST.map(function (loc) { return '<option value="' + escapeHtml(loc) + '">' + escapeHtml(loc) + '</option>'; }).join('')
      + '</select></div>'
      + '<div class="field"><span class="field-label">심각도</span><div class="seg" id="f-severity">'
      + segBtn('minor', true) + segBtn('moderate', false) + segBtn('severe', false)
      + '</div></div>'
      + '<div class="field"><label for="f-note">메모 (선택)</label>'
      + '<textarea id="f-note" rows="3" placeholder="어떤 파손인지, 원인 등"></textarea></div>'
      + '<div class="field"><label for="f-reporter">작성자</label>'
      + '<select id="f-reporter"><option value="">선택</option>'
      + REPORTER_LIST.map(function (n) { return '<option value="' + escapeHtml(n) + '">' + escapeHtml(n) + '</option>'; }).join('')
      + '</select></div>'
      + '<div class="field"><label for="f-photo">사진</label>'
      + '<input type="file" id="f-photo" accept="image/*" capture="environment">'
      + '<div class="photo-preview" id="photo-preview" hidden><img alt="첨부 사진 미리보기"><button type="button" id="photo-remove" aria-label="사진 제거">&times;</button></div>'
      + '</div>'
      + '<div class="form-actions">'
      + '<button type="button" class="btn-secondary" id="btn-cancel-form">취소</button>'
      + '<button type="submit" class="btn-primary"' + (saving ? ' disabled' : '') + '>' + (saving ? '저장 중…' : '기록 추가') + '</button>'
      + '</div>'
      + '</form>'
      + '</div>';
  }

  function matchItems(query) {
    var q = query.trim().toLowerCase();
    if (!q) return ITEMS.slice(0, 50);
    return ITEMS.filter(function (it) {
      return it.name.toLowerCase().indexOf(q) !== -1 || it.code.toLowerCase().indexOf(q) !== -1;
    }).slice(0, 30);
  }

  function renderSuggestionList(matches) {
    if (!matches.length) return '<div class="item-suggestion-empty">일치하는 품목이 없습니다</div>';
    return matches.map(function (it) {
      return '<button type="button" class="item-suggestion" data-item-name="' + escapeHtml(it.name) + '">'
        + '<span class="item-suggestion-code">' + escapeHtml(it.code) + '</span>'
        + '<span class="item-suggestion-name">' + escapeHtml(it.name) + '</span>'
        + '</button>';
    }).join('');
  }

  function segBtn(val, active) {
    return '<button type="button" class="seg-btn' + (active ? ' active' : '') + '" data-value="' + val + '">' + SEVERITY_LABEL[val] + '</button>';
  }

  function renderItemSummary() {
    var rows = itemSummary();
    if (!rows.length) return '';
    var body = rows.map(function (r) {
      return '<div class="summary-row">'
        + '<span class="summary-item">' + escapeHtml(r.item) + '</span>'
        + '<span class="summary-nums"><b>' + r.qty + '</b>개 <span class="summary-dim">(' + r.count + '건)</span></span>'
        + '</div>';
    }).join('');
    return '<div class="panel summary-panel">'
      + '<button type="button" class="summary-toggle" id="btn-summary-toggle">'
      + '<span>품목별 파손 현황 <span class="summary-dim">(' + rows.length + '개 품목)</span></span>'
      + '<span class="summary-arrow' + (summaryExpanded ? ' expanded' : '') + '">&#9662;</span>'
      + '</button>'
      + (summaryExpanded ? '<div class="summary-body">' + body + '</div>' : '')
      + '</div>';
  }

  function renderRecordCard(r) {
    var photo = r.photo ? '<div class="card-photo"><img src="' + r.photo + '" alt="파손 사진" data-lightbox="' + r.id + '"></div>' : '';
    var isPendingDelete = pendingDeleteId === r.id;
    var status = r.status || 'pending';
    var reporterEl = '<span class="card-reporter">' + (r.reporter ? escapeHtml(r.reporter) : '작성자 미기재') + '</span>';
    var footer;
    if (isPendingDelete) {
      footer = reporterEl + '<div class="confirm-row"><span class="card-reporter">정말 삭제할까요?</span><button type="button" class="btn-delete" data-cancel-delete="' + r.id + '">취소</button><button type="button" class="btn-delete confirm" data-confirm-delete="' + r.id + '">삭제</button></div>';
    } else if (isAdmin()) {
      var adminActions = '<div class="admin-actions">'
        + (status === 'pending' ? '<button type="button" class="btn-mini btn-approve" data-approve="' + r.id + '">승인</button>' : '')
        + (status === 'pending' ? '<button type="button" class="btn-mini btn-reject" data-reject="' + r.id + '">반려</button>' : '')
        + (status === 'approved' ? '<button type="button" class="btn-mini btn-reflect" data-reflect="' + r.id + '" data-next="' + (r.reflected ? '0' : '1') + '">' + (r.reflected ? '미반영으로' : '반영 처리') + '</button>' : '')
        + '<button type="button" class="btn-delete" data-delete="' + r.id + '">삭제</button>'
        + '</div>';
      footer = reporterEl + adminActions;
    } else {
      footer = reporterEl;
    }
    return ''
      + '<article class="card sev-' + r.severity + ' status-' + status + '" data-id="' + r.id + '">'
      + photo
      + '<div class="card-body">'
      + '<div class="card-top"><span class="sev-chip sev-' + r.severity + '">' + SEVERITY_LABEL[r.severity] + '</span>'
      + '<span class="status-chip status-' + status + '">' + STATUS_LABEL[status] + '</span>'
      + (status === 'approved' ? '<span class="reflect-chip' + (r.reflected ? ' is-reflected' : '') + '">' + (r.reflected ? '반영' : '미반영') + '</span>' : '')
      + (r.event_date ? '<span class="card-event-date">' + escapeHtml(fmtEventDate(r.event_date)) + ' 발생</span>' : '')
      + '<time class="card-time">' + fmtDate(r.ts) + '</time></div>'
      + '<h3 class="card-item">' + (r.item ? escapeHtml(r.item) : '품목 미기재') + '</h3>'
      + '<div class="card-qty">수량 <b>' + Number(r.qty || 1) + '</b>개</div>'
      + (r.location ? '<div class="card-location">' + escapeHtml(r.location) + '</div>' : '')
      + (r.note ? '<p class="card-note">' + escapeHtml(r.note) + '</p>' : '')
      + '<div class="card-footer">' + footer + '</div>'
      + '</div>'
      + '</article>';
  }

  function renderListInner() {
    var list = visibleRecords();
    if (!list.length) {
      var isDefault = filter === 'all' && statusFilter === 'all' && reflectedFilter === 'all' && !itemFilter;
      return '<div class="empty">' + (isDefault ? '아직 기록된 파손 건이 없습니다.' : '해당 조건의 기록이 없습니다.') + '</div>';
    }
    return list.map(renderRecordCard).join('');
  }

  function render() {
    var root = document.getElementById('root');
    root.innerHTML = renderApp();
  }

  function renderFormOnly() {
    var old = document.getElementById('add-panel');
    if (!old) return;
    var wasHidden = old.hidden;
    old.outerHTML = renderForm();
    var updated = document.getElementById('add-panel');
    if (updated) updated.hidden = wasHidden;
  }

  function renderItemFilterField() {
    return '<div class="field item-filter-field">'
      + '<label for="item-filter-search">품목별 조회</label>'
      + '<input type="text" id="item-filter-search" placeholder="품목명 또는 코드로 검색" autocomplete="off" value="' + (itemFilter ? escapeHtml(itemFilter) : '') + '">'
      + '<div class="item-suggestions" id="item-filter-suggestions" hidden></div>'
      + (itemFilter ? '<div class="selected-item-chip">조회 중: <b>' + escapeHtml(itemFilter) + '</b> <button type="button" id="btn-clear-item-filter">전체보기</button></div>' : '')
      + '</div>';
  }

  function renderItemFilterOnly() {
    var old = document.querySelector('.item-filter-field');
    if (!old) return;
    old.outerHTML = renderItemFilterField();
  }

  function renderListOnly() {
    var el = document.getElementById('records-list');
    if (el) el.innerHTML = loading ? '<div class="empty">불러오는 중…</div>' : renderListInner();
    var filterWraps = document.querySelectorAll('.filters');
    if (filterWraps[0]) {
      var c = counts();
      filterWraps[0].outerHTML = '<div class="filters" role="tablist" aria-label="심각도 필터">'
        + filterChip('all', '전체', c.all) + filterChip('minor', '경미', c.minor)
        + filterChip('moderate', '보통', c.moderate) + filterChip('severe', '심각', c.severe) + '</div>';
    }
    if (filterWraps[1]) {
      var sc = statusCounts();
      filterWraps[1].outerHTML = '<div class="filters" role="tablist" aria-label="상태 필터">'
        + statusChip('all', '전체', sc.all) + statusChip('pending', '대기', sc.pending)
        + statusChip('approved', '승인', sc.approved) + statusChip('rejected', '반려', sc.rejected)
        + '</div>';
    }
    if (filterWraps[2]) {
      var rc = reflectedCounts();
      filterWraps[2].outerHTML = '<div class="filters" role="tablist" aria-label="반영 필터">'
        + reflectedChip('all', '전체', rc.all) + reflectedChip('reflected', '반영', rc.reflected)
        + reflectedChip('unreflected', '미반영', rc.unreflected) + '</div>';
    }
    var summaryEl = document.querySelector('.summary-panel');
    var summaryHtml = loading ? '' : renderItemSummary();
    if (summaryEl) {
      if (summaryHtml) summaryEl.outerHTML = summaryHtml;
      else summaryEl.remove();
    } else if (summaryHtml) {
      var list2 = document.getElementById('records-list');
      if (list2) list2.insertAdjacentHTML('beforebegin', summaryHtml);
    }
  }

  var toastTimer = null;
  function showToast(msg, isDanger) {
    var el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.hidden = false;
    el.className = 'toast' + (isDanger ? ' toast-danger' : '');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.hidden = true; }, 2400);
  }

  function compressImage(file) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function (e) {
        var img = new Image();
        img.onload = function () {
          var maxW = 640;
          var scale = Math.min(1, maxW / img.width);
          var w = Math.round(img.width * scale) || 1;
          var h = Math.round(img.height * scale) || 1;
          var canvas = document.createElement('canvas');
          canvas.width = w; canvas.height = h;
          var ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, w, h);
          resolve(canvas.toDataURL('image/jpeg', 0.55));
        };
        img.onerror = function () { reject(new Error('image load failed')); };
        img.src = e.target.result;
      };
      reader.onerror = function () { reject(new Error('file read failed')); };
      reader.readAsDataURL(file);
    });
  }

  function openLightbox(src) {
    closeLightbox();
    var overlay = document.createElement('div');
    overlay.className = 'lightbox-overlay';
    overlay.id = 'lightbox-overlay';
    overlay.innerHTML = '<div class="lightbox-inner">'
      + '<img src="' + src + '" alt="파손 사진 확대">'
      + '<div class="lightbox-actions">'
      + '<a href="' + src + '" download="dolbogo-photo.jpg" class="lightbox-btn">저장</a>'
      + '<button type="button" class="lightbox-btn" id="lightbox-close">닫기</button>'
      + '</div>'
      + '</div>';
    document.body.appendChild(overlay);
  }

  function closeLightbox() {
    var el = document.getElementById('lightbox-overlay');
    if (el) el.remove();
  }

  function loadRecords() {
    loading = true;
    render();
    fetch('/api/records')
      .then(function (r) { if (!r.ok) throw new Error('bad status'); return r.json(); })
      .then(function (data) {
        state = Array.isArray(data) ? data : [];
        loading = false;
        loadError = false;
        render();
      })
      .catch(function () {
        loading = false;
        loadError = true;
        render();
      });
  }

  function gatherFormRecord() {
    var item = selectedItemName || '';
    var locEl = document.getElementById('f-location');
    var itemLocation = locEl ? locEl.value : '';
    var note = document.getElementById('f-note').value.trim();
    var repEl = document.getElementById('f-reporter');
    var reporter = repEl ? repEl.value : '';
    var qtyRaw = parseInt(document.getElementById('f-qty').value, 10);
    var qty = Number.isFinite(qtyRaw) && qtyRaw > 0 ? qtyRaw : 1;
    var dateEl = document.getElementById('f-date');
    var eventDate = (dateEl && dateEl.value) ? dateEl.value : todayStr();
    var activeSeg = document.querySelector('#f-severity .seg-btn.active');
    var severity = activeSeg ? activeSeg.getAttribute('data-value') : 'minor';
    return { item: item, location: itemLocation, note: note, reporter: reporter, severity: severity, photo: pendingPhoto || null, qty: qty, eventDate: eventDate };
  }

  function wireEvents() {
    var root = document.getElementById('root');

    root.addEventListener('click', function (e) {
      var t = e.target;

      var lightboxImg = t.closest('[data-lightbox]');
      if (lightboxImg && lightboxImg.tagName === 'IMG') {
        openLightbox(lightboxImg.src);
        return;
      }

      var exportBtn = t.closest('#btn-export-xlsx');
      if (exportBtn) {
        if (!adminKey) { showToast('관리자 로그인이 필요합니다', true); return; }
        window.open('/api/export.xlsx?key=' + encodeURIComponent(adminKey), '_blank');
        return;
      }

      var reflectBtn = t.closest('[data-reflect]');
      if (reflectBtn) {
        var reflectId = reflectBtn.getAttribute('data-reflect');
        var nextVal = reflectBtn.getAttribute('data-next') === '1';
        fetch('/api/records/' + encodeURIComponent(reflectId) + '/reflect', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-admin-key': adminKey || '' },
          body: JSON.stringify({ reflected: nextVal })
        })
          .then(function (r) { if (!r.ok) throw new Error('reflect failed'); return r.json(); })
          .then(function () {
            state = state.map(function (r) { return r.id === reflectId ? Object.assign({}, r, { reflected: nextVal }) : r; });
            renderListOnly();
            showToast(nextVal ? '반영 처리됨' : '미반영으로 변경됨', false);
          })
          .catch(function () { showToast('처리 실패', true); });
        return;
      }

      var reflectedChipEl = t.closest('[data-reflected-filter]');
      if (reflectedChipEl) {
        reflectedFilter = reflectedChipEl.getAttribute('data-reflected-filter');
        renderListOnly();
        return;
      }

      var summaryToggle = t.closest('#btn-summary-toggle');
      if (summaryToggle) {
        summaryExpanded = !summaryExpanded;
        try { localStorage.setItem('dolbogo_summary_expanded', summaryExpanded ? '1' : '0'); } catch (err) {}
        renderListOnly();
        return;
      }

      var adminBtn = t.closest('#btn-admin-toggle');
      if (adminBtn) {
        if (isAdmin()) {
          adminKey = null;
          try { localStorage.removeItem('dolbogo_admin_key'); } catch (err) {}
          render();
          showToast('관리자 모드 해제됨', false);
        } else {
          var pw = window.prompt('관리자 비밀번호를 입력하세요');
          if (pw === null) return;
          fetch('/api/login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ password: pw })
          })
            .then(function (r) { if (!r.ok) throw new Error('bad password'); return r.json(); })
            .then(function () {
              adminKey = pw;
              try { localStorage.setItem('dolbogo_admin_key', pw); } catch (err) {}
              render();
              showToast('관리자 모드 활성화됨', false);
            })
            .catch(function () { showToast('비밀번호가 올바르지 않습니다', true); });
        }
        return;
      }

      var approveBtn = t.closest('[data-approve]');
      if (approveBtn) {
        var approveId = approveBtn.getAttribute('data-approve');
        fetch('/api/records/' + encodeURIComponent(approveId) + '/approve', {
          method: 'POST',
          headers: { 'x-admin-key': adminKey || '' }
        })
          .then(function (r) { if (!r.ok) throw new Error('approve failed'); return r.json(); })
          .then(function () {
            state = state.map(function (r) { return r.id === approveId ? Object.assign({}, r, { status: 'approved' }) : r; });
            render();
            showToast('승인됨', false);
          })
          .catch(function () { showToast('승인 실패', true); });
        return;
      }

      var rejectBtn = t.closest('[data-reject]');
      if (rejectBtn) {
        var rejectId = rejectBtn.getAttribute('data-reject');
        fetch('/api/records/' + encodeURIComponent(rejectId) + '/reject', {
          method: 'POST',
          headers: { 'x-admin-key': adminKey || '' }
        })
          .then(function (r) { if (!r.ok) throw new Error('reject failed'); return r.json(); })
          .then(function () {
            state = state.map(function (r) { return r.id === rejectId ? Object.assign({}, r, { status: 'rejected' }) : r; });
            render();
            showToast('반려됨', false);
          })
          .catch(function () { showToast('반려 실패', true); });
        return;
      }

      var suggestion = t.closest('.item-suggestion');
      if (suggestion) {
        var chosenName = suggestion.getAttribute('data-item-name');
        var suggestionsBox = suggestion.closest('.item-suggestions');
        var inFilter = suggestionsBox && suggestionsBox.id === 'item-filter-suggestions';
        if (inFilter) {
          itemFilter = chosenName;
          if (suggestionsBox) { suggestionsBox.hidden = true; suggestionsBox.innerHTML = ''; }
          renderListOnly();
          renderItemFilterOnly();
        } else {
          selectedItemName = chosenName;
          var searchInput = document.getElementById('f-item-search');
          if (searchInput) searchInput.value = selectedItemName;
          if (suggestionsBox) { suggestionsBox.hidden = true; suggestionsBox.innerHTML = ''; }
          var chipWrap = searchInput ? searchInput.parentElement : null;
          var existingChip = chipWrap ? chipWrap.querySelector('.selected-item-chip') : null;
          if (chipWrap) {
            var chipHtml = '<div class="selected-item-chip">선택됨: <b>' + escapeHtml(selectedItemName) + '</b> <button type="button" id="btn-clear-item">변경</button></div>';
            if (existingChip) existingChip.outerHTML = chipHtml;
            else chipWrap.insertAdjacentHTML('beforeend', chipHtml);
          }
          var qtyInput = document.getElementById('f-qty');
          if (qtyInput) qtyInput.focus();
        }
        return;
      }

      var clearItemBtn = t.closest('#btn-clear-item');
      if (clearItemBtn) {
        selectedItemName = null;
        var si = document.getElementById('f-item-search');
        if (si) { si.value = ''; si.focus(); }
        var chip = clearItemBtn.closest('.selected-item-chip');
        if (chip) chip.remove();
        return;
      }

      var clearItemFilterBtn = t.closest('#btn-clear-item-filter');
      if (clearItemFilterBtn) {
        itemFilter = '';
        renderListOnly();
        renderItemFilterOnly();
        return;
      }

      var openBtn = t.closest('#btn-open-form');
      if (openBtn) {
        selectedItemName = null;
        renderFormOnly();
        var panel = document.getElementById('add-panel');
        if (panel) panel.hidden = false;
        var first = document.getElementById('f-item-search');
        if (first) first.focus();
        return;
      }

      var cancelBtn = t.closest('#btn-cancel-form');
      if (cancelBtn) {
        selectedItemName = null;
        pendingPhoto = null;
        renderFormOnly();
        var panel2 = document.getElementById('add-panel');
        if (panel2) panel2.hidden = true;
        return;
      }

      var statusChipEl = t.closest('[data-status-filter]');
      if (statusChipEl) {
        statusFilter = statusChipEl.getAttribute('data-status-filter');
        renderListOnly();
        return;
      }

      var chip = t.closest('.chip');
      if (chip) {
        filter = chip.getAttribute('data-filter');
        renderListOnly();
        return;
      }

      var seg = t.closest('.seg-btn');
      if (seg) {
        var siblings = seg.parentElement.querySelectorAll('.seg-btn');
        siblings.forEach(function (b) { b.classList.remove('active'); });
        seg.classList.add('active');
        return;
      }

      var photoRemove = t.closest('#photo-remove');
      if (photoRemove) {
        pendingPhoto = null;
        var f = document.getElementById('f-photo');
        if (f) f.value = '';
        document.getElementById('photo-preview').hidden = true;
        return;
      }

      var delBtn = t.closest('[data-delete]');
      if (delBtn) {
        pendingDeleteId = delBtn.getAttribute('data-delete');
        renderListOnly();
        return;
      }
      var cancelDel = t.closest('[data-cancel-delete]');
      if (cancelDel) {
        pendingDeleteId = null;
        renderListOnly();
        return;
      }
      var confirmDel = t.closest('[data-confirm-delete]');
      if (confirmDel) {
        var id = confirmDel.getAttribute('data-confirm-delete');
        pendingDeleteId = null;
        fetch('/api/records/' + encodeURIComponent(id), { method: 'DELETE', headers: { 'x-admin-key': adminKey || '' } })
          .then(function (r) { if (!r.ok) throw new Error('delete failed'); })
          .then(function () {
            state = state.filter(function (r) { return r.id !== id; });
            render();
            showToast('삭제됨', false);
          })
          .catch(function () { showToast('삭제 실패 — 다시 시도해주세요', true); });
        return;
      }
    });

    root.addEventListener('input', function (e) {
      if (e.target && e.target.id === 'f-item-search') {
        var box = document.getElementById('item-suggestions');
        if (!box) return;
        var q = e.target.value;
        if (selectedItemName && q !== selectedItemName) selectedItemName = null;
        box.hidden = false;
        box.innerHTML = renderSuggestionList(matchItems(q));
      }
      if (e.target && e.target.id === 'item-filter-search') {
        var fbox = document.getElementById('item-filter-suggestions');
        if (!fbox) return;
        fbox.hidden = false;
        fbox.innerHTML = renderSuggestionList(matchItems(e.target.value));
      }
    });

    root.addEventListener('focusin', function (e) {
      if (e.target && e.target.id === 'f-item-search') {
        var box = document.getElementById('item-suggestions');
        if (!box) return;
        box.hidden = false;
        box.innerHTML = renderSuggestionList(matchItems(e.target.value));
      }
      if (e.target && e.target.id === 'item-filter-search') {
        var fbox2 = document.getElementById('item-filter-suggestions');
        if (!fbox2) return;
        fbox2.hidden = false;
        fbox2.innerHTML = renderSuggestionList(matchItems(e.target.value));
      }
    });

    root.addEventListener('focusout', function (e) {
      if (e.target && e.target.id === 'f-item-search') {
        setTimeout(function () {
          var box = document.getElementById('item-suggestions');
          if (box) box.hidden = true;
        }, 150);
      }
      if (e.target && e.target.id === 'item-filter-search') {
        setTimeout(function () {
          var fbox3 = document.getElementById('item-filter-suggestions');
          if (fbox3) fbox3.hidden = true;
        }, 150);
      }
    });

    root.addEventListener('change', function (e) {
      if (e.target && e.target.id === 'f-photo') {
        var file = e.target.files && e.target.files[0];
        if (!file) return;
        compressImage(file).then(function (dataUrl) {
          pendingPhoto = dataUrl;
          var prev = document.getElementById('photo-preview');
          prev.hidden = false;
          prev.querySelector('img').src = dataUrl;
        }).catch(function () {
          showToast('사진을 불러오지 못했어요', true);
        });
      }
    });

    root.addEventListener('submit', function (e) {
      if (e.target && e.target.id === 'add-form') {
        e.preventDefault();
        if (!selectedItemName) {
          showToast('목록에서 품목을 선택해주세요', true);
          return;
        }
        var record = gatherFormRecord();
        pendingPhoto = null;
        saving = true;
        render();
        fetch('/api/records', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(record)
        })
          .then(function (r) { if (!r.ok) throw new Error('save failed'); return r.json(); })
          .then(function (saved) {
            state = state.concat([saved]);
            selectedItemName = null;
            saving = false;
            var panel = document.getElementById('add-panel');
            var wasOpen = panel && !panel.hidden;
            render();
            if (wasOpen) {
              var p = document.getElementById('add-panel');
              if (p) p.hidden = false;
            }
            showToast('저장됨', false);
          })
          .catch(function () {
            saving = false;
            render();
            showToast('저장 실패 — 다시 시도해주세요', true);
          });
      }
    });

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') closeLightbox();
    });

    document.addEventListener('click', function (e) {
      if (e.target && (e.target.id === 'lightbox-close' || e.target.id === 'lightbox-overlay')) {
        closeLightbox();
      }
    });
  }

  function resetSeg() {
    var seg = document.getElementById('f-severity');
    if (!seg) return;
    var buttons = seg.querySelectorAll('.seg-btn');
    buttons.forEach(function (b) { b.classList.toggle('active', b.getAttribute('data-value') === 'minor'); });
  }

  render();
  wireEvents();
  loadRecords();
})();
