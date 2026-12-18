(function () {
  'use strict';

  var API_ENDPOINT = '/api/v1/map';
  var REFRESH_MS = 15000;
  var FETCH_TIMEOUT_MS = 9000;
  var SVG_NS = 'http://www.w3.org/2000/svg';

  var NODE_W = 188;
  var NODE_H = 62;
  var COL_GAP = 92;
  var ROW_GAP = 26;
  var COMP_GAP = 46;
  var ISO_GAP_X = 30;
  var ISO_GAP_Y = 22;
  var CANVAS_PAD = 38;
  var MIN_VIEW_W = 760;
  var MIN_VIEW_H = 330;
  var MAX_COL_ROWS = 5;
  var NARROW_BREAKPOINT = 768;
  var NODE_TITLE_SVG_PX = 13;
  var MIN_SCREEN_TITLE_PX = 12.2;

  var PROVIDER_META = {
    'native': { short: '本机', full: '本机进程 (native)' },
    'docker': { short: 'Docker', full: 'Docker 容器 (docker)' },
    'aliyun-rds': { short: '阿里云 RDS', full: '阿里云 RDS (aliyun-rds)' },
    'aliyun-redis': { short: '阿里云 Redis', full: '阿里云 Redis (aliyun-redis)' },
    'external': { short: '外部', full: '外部服务 (external)' }
  };

  var CHECK_META = {
    'heartbeat': { short: '心跳', full: '主动心跳 (heartbeat)' },
    'tcp': { short: 'TCP', full: 'TCP 探活 (tcp)' },
    'http': { short: 'HTTP', full: 'HTTP 探活 (http)' },
    'manual': { short: '手动', full: '手动标记 (manual)' }
  };

  var STATUS_LABEL = {
    'up': '正常',
    'down': '异常',
    'unknown': '未知'
  };

  var SOURCE_LABEL = {
    'declared': '声明',
    'reported': '上报',
    'both': '声明+上报'
  };

  var state = {
    hasLoaded: false,
    isFetching: false,
    lastFetchAt: 0,
    lastSuccessAt: null,
    errorMsg: '',
    demo: false,
    generatedAt: null,
    services: [],
    serviceMap: new Map(),
    edges: [],
    selectedId: null,
    searchQuery: '',
    statusFilter: 'all',
    providerFilter: 'all',
    layout: null,
    topologySig: '',
    camera: { zoom: 1, panX: 0, panY: 0 },
    needsDefaultCamera: false,
    userAdjustedCamera: false,
    lastNarrowMode: false,
    refreshTimer: null
  };

  var dom = {};

  function cacheDom() {
    dom.demoBadge = document.getElementById('demo-badge');
    dom.demoBanner = document.getElementById('demo-banner');
    dom.errorBanner = document.getElementById('error-banner');
    dom.errorMessage = document.getElementById('error-message');
    dom.btnRetry = document.getElementById('btn-retry');
    dom.metricTotal = document.getElementById('metric-total');
    dom.metricUp = document.getElementById('metric-up');
    dom.metricDown = document.getElementById('metric-down');
    dom.metricUnknown = document.getElementById('metric-unknown');
    dom.syncStatus = document.getElementById('sync-status');
    dom.btnRefresh = document.getElementById('btn-refresh');
    dom.refreshText = document.getElementById('refresh-text');

    dom.graphMeta = document.getElementById('graph-meta');
    dom.graphViewport = document.getElementById('graph-viewport');
    dom.svg = document.getElementById('topology-svg');
    dom.graphZones = document.getElementById('graph-zones');
    dom.graphEdges = document.getElementById('graph-edges');
    dom.graphNodes = document.getElementById('graph-nodes');
    dom.graphOverlay = document.getElementById('graph-overlay');
    dom.graphOverlayTitle = document.getElementById('graph-overlay-title');
    dom.graphOverlayDesc = document.getElementById('graph-overlay-desc');
    dom.btnClearFocus = document.getElementById('btn-clear-focus');
    dom.btnZoomIn = document.getElementById('btn-zoom-in');
    dom.btnZoomOut = document.getElementById('btn-zoom-out');
    dom.btnZoomReset = document.getElementById('btn-zoom-reset');

    dom.dossierHeading = document.getElementById('dossier-heading');
    dom.btnDossierClose = document.getElementById('btn-dossier-close');
    dom.dossierContent = document.getElementById('dossier-content');

    dom.inventoryCount = document.getElementById('inventory-count');
    dom.searchInput = document.getElementById('search-input');
    dom.btnClearSearch = document.getElementById('btn-clear-search');
    dom.statusFilterGroup = document.getElementById('status-filter-group');
    dom.providerFilterGroup = document.getElementById('provider-filter-group');
    dom.serviceTbody = document.getElementById('service-tbody');
    dom.inventoryEmpty = document.getElementById('inventory-empty');
  }

  /* ---------- Safe Data Normalization & Formatting ---------- */

  function cleanStr(val, maxLen) {
    if (val === null || val === undefined) return '';
    var t = typeof val;
    if (t !== 'string' && t !== 'number' && t !== 'boolean') return '';
    var limit = maxLen || 512;
    return String(val).trim().slice(0, limit);
  }

  function getProviderLabel(key, full) {
    if (!key) return full ? '未指定' : '—';
    var item = PROVIDER_META[key];
    if (item) return full ? item.full : item.short;
    return key;
  }

  function getCheckLabel(key, full) {
    if (!key) return full ? '未指定' : '';
    var item = CHECK_META[key];
    if (item) return full ? item.full : item.short;
    return key;
  }

  function pad2(n) {
    return n < 10 ? '0' + n : String(n);
  }

  function formatTimestamp(isoStr) {
    if (!isoStr) return { empty: true, rel: '—', abs: '' };
    var ms = Date.parse(isoStr);
    if (!Number.isFinite(ms)) {
      return { empty: false, rel: isoStr, abs: '' };
    }
    var diffSec = Math.round((Date.now() - ms) / 1000);
    var rel;
    if (diffSec < -5) {
      var ahead = Math.abs(diffSec);
      rel = ahead < 60 ? ahead + ' 秒后' : Math.round(ahead / 60) + ' 分钟后';
    } else if (diffSec <= 5) {
      rel = '刚刚';
    } else if (diffSec < 60) {
      rel = diffSec + ' 秒前';
    } else if (diffSec < 3600) {
      rel = Math.floor(diffSec / 60) + ' 分钟前';
    } else if (diffSec < 86400) {
      rel = Math.floor(diffSec / 3600) + ' 小时前';
    } else {
      rel = Math.floor(diffSec / 86400) + ' 天前';
    }

    var d = new Date(ms);
    var abs =
      d.getFullYear() + '-' +
      pad2(d.getMonth() + 1) + '-' +
      pad2(d.getDate()) + ' ' +
      pad2(d.getHours()) + ':' +
      pad2(d.getMinutes()) + ':' +
      pad2(d.getSeconds());

    return { empty: false, rel: rel, abs: abs };
  }

  function formatClock(dateObj) {
    if (!dateObj) return '--:--:--';
    return pad2(dateObj.getHours()) + ':' + pad2(dateObj.getMinutes()) + ':' + pad2(dateObj.getSeconds());
  }

  function truncateVisual(text, maxUnits) {
    if (!text) return '';
    var units = 0;
    var out = '';
    var chars = Array.from(text);
    for (var i = 0; i < chars.length; i++) {
      var ch = chars[i];
      var code = ch.codePointAt(0) || 0;
      var isUpper = code >= 65 && code <= 90;
      var w = code > 0x024f ? 1.85 : (ch === 'W' || ch === 'M' || ch === '@' || ch === '%' ? 1.3 : (isUpper ? 1.15 : 1));
      if (units + w > maxUnits && i < chars.length - 1) {
        return out + '…';
      }
      if (units + w > maxUnits + 0.5) {
        return out + '…';
      }
      out += ch;
      units += w;
    }
    return out;
  }

  function normalizeMapPayload(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      throw new Error('接口返回格式异常（非 JSON 对象）');
    }
    if (raw.services !== undefined && raw.services !== null && !Array.isArray(raw.services)) {
      throw new Error('接口返回 services 字段不是数组');
    }
    if (raw.edges !== undefined && raw.edges !== null && !Array.isArray(raw.edges)) {
      throw new Error('接口返回 edges 字段不是数组');
    }

    var demo = raw.demo === true;
    var generatedAt = cleanStr(raw.generatedAt, 64) || null;
    var rawServices = Array.isArray(raw.services) ? raw.services : [];
    var rawEdges = Array.isArray(raw.edges) ? raw.edges : [];

    var services = [];
    var serviceMap = new Map();

    for (var i = 0; i < rawServices.length; i++) {
      var item = rawServices[i];
      if (!item || typeof item !== 'object') continue;
      var id = cleanStr(item.id, 128);
      if (!id || serviceMap.has(id)) continue;

      var stRaw = cleanStr(item.status, 32).toLowerCase();
      var status = (stRaw === 'up' || stRaw === 'down' || stRaw === 'unknown') ? stRaw : 'unknown';

      var provRaw = cleanStr(item.provider, 64);
      var provLower = provRaw.toLowerCase();
      var provider = PROVIDER_META[provLower] ? provLower : provRaw;

      var chkRaw = cleanStr(item.check, 64);
      var chkLower = chkRaw.toLowerCase();
      var check = CHECK_META[chkLower] ? chkLower : chkRaw;

      var svc = {
        id: id,
        name: cleanStr(item.name, 200) || id,
        desc: cleanStr(item.desc, 1024),
        provider: provider,
        path: cleanStr(item.path, 1024),
        listen: cleanStr(item.listen, 512),
        check: check,
        status: status,
        lastSeen: cleanStr(item.lastSeen, 64) || null,
        lastChecked: cleanStr(item.lastChecked, 64) || null
      };
      services.push(svc);
      serviceMap.set(id, svc);
    }

    var edgeDedup = new Map();
    var edges = [];

    for (var j = 0; j < rawEdges.length; j++) {
      var e = rawEdges[j];
      if (!e || typeof e !== 'object') continue;
      var from = cleanStr(e.from, 128);
      var to = cleanStr(e.to, 128);
      if (!from || !to || !serviceMap.has(from) || !serviceMap.has(to)) continue;

      var srcRaw = cleanStr(e.source, 32).toLowerCase();
      var source = (srcRaw === 'declared' || srcRaw === 'reported' || srcRaw === 'both') ? srcRaw : 'reported';

      var key = from + '\u0000' + to;
      if (edgeDedup.has(key)) {
        var existing = edgeDedup.get(key);
        if (existing.source !== source) {
          existing.source = 'both';
        }
      } else {
        var edgeObj = { from: from, to: to, source: source };
        edgeDedup.set(key, edgeObj);
        edges.push(edgeObj);
      }
    }

    var sigParts = services.map(function (s) { return s.id; });
    sigParts.push('||');
    for (var k = 0; k < edges.length; k++) {
      sigParts.push(edges[k].from + '->' + edges[k].to);
    }

    return {
      demo: demo,
      generatedAt: generatedAt,
      services: services,
      serviceMap: serviceMap,
      edges: edges,
      topologySig: sigParts.join('|')
    };
  }

  /* ---------- DOM Creation Helpers (XSS-safe) ---------- */

  function makeEl(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function makeSvg(tag, attrs) {
    var node = document.createElementNS(SVG_NS, tag);
    if (attrs) {
      var keys = Object.keys(attrs);
      for (var i = 0; i < keys.length; i++) {
        node.setAttribute(keys[i], String(attrs[keys[i]]));
      }
    }
    return node;
  }

  function makeStatusBadge(status) {
    var badge = makeEl('span', 'status-badge badge-' + status);
    var dot = makeEl('span', 'status-dot dot-' + status);
    dot.setAttribute('aria-hidden', 'true');
    badge.appendChild(dot);
    badge.appendChild(makeEl('span', '', STATUS_LABEL[status] || '未知'));
    return badge;
  }

  function makeSourceTag(source) {
    var norm = SOURCE_LABEL[source] ? source : 'reported';
    return makeEl('span', 'source-tag source-' + norm, SOURCE_LABEL[norm]);
  }

  /* ---------- Directed Graph Layout Engine ---------- */

  function orderForCycleBreaking(ids, dagEdges) {
    var active = new Set(ids);
    var left = [];
    var right = [];

    function getDegrees() {
      var inDeg = new Map();
      var outDeg = new Map();
      active.forEach(function (id) {
        inDeg.set(id, 0);
        outDeg.set(id, 0);
      });
      for (var i = 0; i < dagEdges.length; i++) {
        var e = dagEdges[i];
        if (active.has(e.from) && active.has(e.to)) {
          outDeg.set(e.from, outDeg.get(e.from) + 1);
          inDeg.set(e.to, inDeg.get(e.to) + 1);
        }
      }
      return { inDeg: inDeg, outDeg: outDeg };
    }

    while (active.size > 0) {
      var changed = true;
      while (changed && active.size > 0) {
        changed = false;
        var deg1 = getDegrees();
        for (var i = ids.length - 1; i >= 0; i--) {
          var sinkId = ids[i];
          if (active.has(sinkId) && deg1.outDeg.get(sinkId) === 0) {
            active.delete(sinkId);
            right.unshift(sinkId);
            changed = true;
          }
        }
        var deg2 = getDegrees();
        for (var j = 0; j < ids.length; j++) {
          var srcId = ids[j];
          if (active.has(srcId) && deg2.inDeg.get(srcId) === 0) {
            active.delete(srcId);
            left.push(srcId);
            changed = true;
          }
        }
      }

      if (active.size > 0) {
        var deg3 = getDegrees();
        var bestId = null;
        var bestScore = -Infinity;
        for (var k = 0; k < ids.length; k++) {
          var cand = ids[k];
          if (!active.has(cand)) continue;
          var score = deg3.outDeg.get(cand) - deg3.inDeg.get(cand);
          if (score > bestScore) {
            bestScore = score;
            bestId = cand;
          }
        }
        if (bestId !== null) {
          active.delete(bestId);
          left.push(bestId);
        }
      }
    }

    return left.concat(right);
  }

  function forwardCurveHitsNode(x1, y1, x2, y2, mid) {
    if (x2 <= x1) return false;
    var padY = 16;
    var top = mid.y - padY;
    var bot = mid.y + NODE_H + padY;
    var left = mid.x - 6;
    var right = mid.x + NODE_W + 6;
    for (var sIdx = 0; sIdx <= 4; sIdx++) {
      var sx = left + (right - left) * (sIdx / 4);
      var t = Math.max(0, Math.min(1, (sx - x1) / (x2 - x1)));
      var ease = t * t * (3 - 2 * t);
      var cy = y1 + ease * (y2 - y1);
      if (cy >= top && cy <= bot) {
        return true;
      }
    }
    return false;
  }

  function layoutConnectedComponent(compServices, compEdges) {
    var ids = compServices.map(function (s) { return s.id; });
    var svcById = new Map();
    compServices.forEach(function (s) { svcById.set(s.id, s); });

    if (compServices.length === 1) {
      var single = compServices[0];
      return {
        nodes: [{
          service: single,
          x: 0,
          y: 28,
          col: 0,
          row: 0
        }],
        edgePlans: compEdges.map(function (e) {
          return { edge: e, kind: 'self' };
        }),
        width: NODE_W + 32,
        height: NODE_H + 32
      };
    }

    var nonSelfEdges = compEdges.filter(function (e) { return e.from !== e.to; });
    var linearOrder = orderForCycleBreaking(ids, nonSelfEdges);
    var rank = new Map();
    linearOrder.forEach(function (id, idx) { rank.set(id, idx); });

    var fwdOut = new Map();
    var fwdIn = new Map();
    ids.forEach(function (id) {
      fwdOut.set(id, []);
      fwdIn.set(id, []);
    });

    nonSelfEdges.forEach(function (e) {
      if (rank.get(e.from) < rank.get(e.to)) {
        fwdOut.get(e.from).push(e.to);
        fwdIn.get(e.to).push(e.from);
      }
    });

    var layer = new Map();
    linearOrder.forEach(function (id) { layer.set(id, 0); });

    linearOrder.forEach(function (u) {
      var base = layer.get(u);
      var targets = fwdOut.get(u);
      for (var i = 0; i < targets.length; i++) {
        var v = targets[i];
        if (layer.get(v) < base + 1) {
          layer.set(v, base + 1);
        }
      }
    });

    for (var r = linearOrder.length - 1; r >= 0; r--) {
      var nodeU = linearOrder[r];
      if (fwdIn.get(nodeU).length === 0 && fwdOut.get(nodeU).length > 0) {
        var minTarget = Infinity;
        var outs = fwdOut.get(nodeU);
        for (var m = 0; m < outs.length; m++) {
          minTarget = Math.min(minTarget, layer.get(outs[m]));
        }
        if (Number.isFinite(minTarget) && minTarget > 1) {
          layer.set(nodeU, minTarget - 1);
        }
      }
    }

    var maxLayer = 0;
    ids.forEach(function (id) {
      if (layer.get(id) > maxLayer) maxLayer = layer.get(id);
    });

    var rawCols = [];
    for (var c = 0; c <= maxLayer; c++) rawCols.push([]);
    linearOrder.forEach(function (id) {
      rawCols[layer.get(id)].push(id);
    });

    var cols = [];
    for (var rc = 0; rc < rawCols.length; rc++) {
      var group = rawCols[rc];
      if (group.length === 0) continue;
      for (var start = 0; start < group.length; start += MAX_COL_ROWS) {
        cols.push(group.slice(start, start + MAX_COL_ROWS));
      }
    }

    var colOf = new Map();
    cols.forEach(function (colArr, cIdx) {
      colArr.forEach(function (id) { colOf.set(id, cIdx); });
    });

    var neighbors = new Map();
    ids.forEach(function (id) { neighbors.set(id, []); });
    nonSelfEdges.forEach(function (e) {
      neighbors.get(e.from).push(e.to);
      neighbors.get(e.to).push(e.from);
    });

    for (var sweep = 0; sweep < 8; sweep++) {
      var forwardSweep = (sweep % 2 === 0);
      var startC = forwardSweep ? 1 : cols.length - 2;
      var endC = forwardSweep ? cols.length : -1;
      var stepC = forwardSweep ? 1 : -1;

      var rowOf = new Map();
      cols.forEach(function (colArr) {
        colArr.forEach(function (id, rIdx) { rowOf.set(id, rIdx); });
      });

      for (var colIdx = startC; colIdx !== endC; colIdx += stepC) {
        var currentCol = cols[colIdx];
        var scored = currentCol.map(function (id, idx) {
          var adj = neighbors.get(id);
          var sum = 0;
          var weight = 0;
          for (var n = 0; n < adj.length; n++) {
            var nb = adj[n];
            var nbCol = colOf.get(nb);
            if ((forwardSweep && nbCol < colIdx) || (!forwardSweep && nbCol > colIdx)) {
              var dist = Math.abs(colIdx - nbCol);
              var w = dist === 1 ? 2 : 1;
              sum += rowOf.get(nb) * w;
              weight += w;
            }
          }
          return {
            id: id,
            idx: idx,
            bary: weight > 0 ? (sum / weight) : idx
          };
        });

        scored.sort(function (a, b) {
          if (Math.abs(a.bary - b.bary) > 0.001) return a.bary - b.bary;
          return a.idx - b.idx;
        });

        cols[colIdx] = scored.map(function (item) { return item.id; });
        cols[colIdx].forEach(function (id, rIdx) { rowOf.set(id, rIdx); });
      }
    }

    var maxRows = 1;
    cols.forEach(function (colArr) {
      if (colArr.length > maxRows) maxRows = colArr.length;
    });

    var coreH = maxRows * NODE_H + (maxRows - 1) * ROW_GAP;
    var coreW = cols.length * NODE_W + (cols.length - 1) * COL_GAP;
    var posMap = new Map();

    cols.forEach(function (colArr, cIdx) {
      var colH = colArr.length * NODE_H + (colArr.length - 1) * ROW_GAP;
      var yStart = (coreH - colH) / 2;
      colArr.forEach(function (id, rIdx) {
        posMap.set(id, {
          service: svcById.get(id),
          x: cIdx * (NODE_W + COL_GAP),
          y: yStart + rIdx * (NODE_H + ROW_GAP),
          col: cIdx,
          row: rIdx
        });
      });
    });

    var directedSet = new Set();
    compEdges.forEach(function (e) {
      directedSet.add(e.from + '\u0000' + e.to);
    });

    var topExtra = 0;
    var bottomExtra = 0;
    var rightExtra = 0;
    var topLane = 0;
    var bottomLane = 0;
    var fwdTopLane = 0;
    var fwdBottomLane = 0;
    var sameColLanes = new Map();
    var edgePlans = [];
    var localNodes = Array.from(posMap.values());

    compEdges.forEach(function (e) {
      var uPos = posMap.get(e.from);
      var vPos = posMap.get(e.to);

      if (e.from === e.to) {
        if (uPos.y < 28) topExtra = Math.max(topExtra, 28 - uPos.y);
        if (uPos.col === cols.length - 1) rightExtra = Math.max(rightExtra, 30);
        edgePlans.push({ edge: e, kind: 'self' });
        return;
      }

      var hasReverse = directedSet.has(e.to + '\u0000' + e.from);
      var colDiff = vPos.col - uPos.col;

      if (hasReverse && Math.abs(colDiff) === 1 && Math.abs(uPos.y - vPos.y) <= NODE_H + ROW_GAP) {
        edgePlans.push({
          edge: e,
          kind: colDiff === 1 ? 'pair-fwd' : 'pair-rev'
        });
        return;
      }

      if (colDiff === 0) {
        var cLane = sameColLanes.get(uPos.col) || 0;
        sameColLanes.set(uPos.col, cLane + 1);
        if (uPos.col === cols.length - 1) {
          rightExtra = Math.max(rightExtra, 40 + cLane * 14);
        }
        edgePlans.push({ edge: e, kind: 'same-col', lane: cLane });
        return;
      }

      if (colDiff < 0) {
        var uCy = uPos.y + NODE_H / 2;
        var vCy = vPos.y + NODE_H / 2;
        var useTop = (uCy <= coreH * 0.4 && vCy <= coreH * 0.4);
        if (useTop) {
          var tLane = topLane++;
          var relTopY = -(26 + tLane * 18);
          topExtra = Math.max(topExtra, 34 + tLane * 18);
          edgePlans.push({ edge: e, kind: 'back-top', relArcY: relTopY });
        } else {
          var bLane = bottomLane++;
          var relBotY = coreH + 26 + bLane * 18;
          bottomExtra = Math.max(bottomExtra, 34 + bLane * 18);
          edgePlans.push({ edge: e, kind: 'back-bottom', relArcY: relBotY });
        }
        return;
      }

      var fwdPlan = { edge: e, kind: 'forward' };
      if (colDiff > 1) {
        var ux1 = uPos.x + NODE_W;
        var uy1 = uPos.y + NODE_H / 2;
        var vx2 = vPos.x;
        var vy2 = vPos.y + NODE_H / 2;
        var midNodes = [];
        var collides = false;

        for (var mIdx = 0; mIdx < localNodes.length; mIdx++) {
          var midNode = localNodes[mIdx];
          if (midNode.col <= uPos.col || midNode.col >= vPos.col) continue;
          midNodes.push(midNode);
          if (!collides && forwardCurveHitsNode(ux1, uy1, vx2, vy2, midNode)) {
            collides = true;
          }
        }

        if (collides && midNodes.length > 0) {
          var minMidY = Infinity;
          var maxMidBot = -Infinity;
          var obsMinX = Infinity;
          var obsMaxX = -Infinity;
          for (var q = 0; q < midNodes.length; q++) {
            var mn = midNodes[q];
            if (mn.y < minMidY) minMidY = mn.y;
            if (mn.y + NODE_H > maxMidBot) maxMidBot = mn.y + NODE_H;
            if (mn.x < obsMinX) obsMinX = mn.x;
            if (mn.x + NODE_W > obsMaxX) obsMaxX = mn.x + NODE_W;
          }

          var topBase = minMidY - 24;
          var botBase = maxMidBot + 24;
          var topPenalty = (minMidY <= 10 ? topLane : fwdTopLane) * 20;
          var botPenalty = (maxMidBot >= coreH - 10 ? bottomLane : fwdBottomLane) * 20;
          var topCost = Math.abs(uy1 - topBase) + Math.abs(vy2 - topBase) + topPenalty;
          var botCost = Math.abs(uy1 - botBase) + Math.abs(vy2 - botBase) + botPenalty;

          if (topCost <= botCost) {
            var dTopLane = minMidY <= 10 ? (topLane++) : (fwdTopLane++);
            var relCorrTop = minMidY - (24 + dTopLane * 16);
            if (relCorrTop < 0) {
              topExtra = Math.max(topExtra, -relCorrTop + 10);
            }
            fwdPlan.relCorridorY = relCorrTop;
            fwdPlan.detourLane = dTopLane;
          } else {
            var dBotLane = maxMidBot >= coreH - 10 ? (bottomLane++) : (fwdBottomLane++);
            var relCorrBot = maxMidBot + (24 + dBotLane * 16);
            if (relCorrBot > coreH) {
              bottomExtra = Math.max(bottomExtra, relCorrBot - coreH + 10);
            }
            fwdPlan.relCorridorY = relCorrBot;
            fwdPlan.detourLane = dBotLane;
          }
          fwdPlan.obsMinX = obsMinX;
          fwdPlan.obsMaxX = obsMaxX;
        }
      }

      edgePlans.push(fwdPlan);
    });

    var placedNodes = [];
    posMap.forEach(function (nodeObj) {
      nodeObj.y += topExtra;
      placedNodes.push(nodeObj);
    });

    edgePlans.forEach(function (plan) {
      if (plan.kind === 'back-top' || plan.kind === 'back-bottom') {
        plan.arcY = plan.relArcY + topExtra;
      }
      if (typeof plan.relCorridorY === 'number') {
        plan.corridorY = plan.relCorridorY + topExtra;
      }
      plan.compCenterY = topExtra + coreH / 2;
    });

    return {
      nodes: placedNodes,
      edgePlans: edgePlans,
      width: coreW + rightExtra,
      height: coreH + topExtra + bottomExtra
    };
  }

  function buildEdgePath(plan, nodeLayoutMap, allCompNodes, outSlotMap, inSlotMap) {
    var e = plan.edge;
    var u = nodeLayoutMap.get(e.from);
    var v = nodeLayoutMap.get(e.to);

    if (plan.kind === 'self') {
      var sx = u.x + NODE_W - 34;
      var sy = u.y;
      var ex = u.x + NODE_W;
      var ey = u.y + 20;
      return (
        'M ' + sx + ' ' + sy +
        ' C ' + sx + ' ' + (sy - 25) + ', ' + (ex + 26) + ' ' + (sy - 25) + ', ' + (ex + 26) + ' ' + (sy - 2) +
        ' C ' + (ex + 26) + ' ' + (ey - 1) + ', ' + (ex + 12) + ' ' + ey + ', ' + ex + ' ' + ey
      );
    }

    if (plan.kind === 'pair-fwd') {
      var py1 = u.y + NODE_H / 2 - 11;
      var py2 = v.y + NODE_H / 2 - 11;
      var px1 = u.x + NODE_W;
      var px2 = v.x;
      var pmx = (px1 + px2) / 2;
      return 'M ' + px1 + ' ' + py1 + ' C ' + pmx + ' ' + (py1 - 12) + ', ' + pmx + ' ' + (py2 - 12) + ', ' + px2 + ' ' + py2;
    }

    if (plan.kind === 'pair-rev') {
      var ry1 = u.y + NODE_H / 2 + 11;
      var ry2 = v.y + NODE_H / 2 + 11;
      var rx1 = u.x;
      var rx2 = v.x + NODE_W;
      var rmx = (rx1 + rx2) / 2;
      return 'M ' + rx1 + ' ' + ry1 + ' C ' + rmx + ' ' + (ry1 + 12) + ', ' + rmx + ' ' + (ry2 + 12) + ', ' + rx2 + ' ' + ry2;
    }

    if (plan.kind === 'same-col') {
      var cx1 = u.x + NODE_W;
      var cy1 = u.y + NODE_H / 2 + (v.y > u.y ? 8 : -8);
      var cx2 = v.x + NODE_W;
      var cy2 = v.y + NODE_H / 2 + (v.y > u.y ? -8 : 8);
      var bulge = Math.max(cx1, cx2) + 34 + (plan.lane || 0) * 14;
      return 'M ' + cx1 + ' ' + cy1 + ' C ' + bulge + ' ' + cy1 + ', ' + bulge + ' ' + cy2 + ', ' + cx2 + ' ' + cy2;
    }

    if (plan.kind === 'back-bottom') {
      var bx1 = u.x + NODE_W / 2 + 10;
      var by1 = u.y + NODE_H;
      var bx2 = v.x + NODE_W / 2 - 6;
      var by2 = v.y + NODE_H;
      var arcB = Math.max(plan.arcY, by1 + 24, by2 + 24);
      return (
        'M ' + bx1 + ' ' + by1 +
        ' C ' + bx1 + ' ' + arcB + ', ' + bx2 + ' ' + arcB + ', ' + bx2 + ' ' + by2
      );
    }

    if (plan.kind === 'back-top') {
      var tx1 = u.x + NODE_W / 2 + 10;
      var ty1 = u.y;
      var tx2 = v.x + NODE_W / 2 - 6;
      var ty2 = v.y;
      var arcT = Math.min(plan.arcY, ty1 - 24, ty2 - 24);
      return (
        'M ' + tx1 + ' ' + ty1 +
        ' C ' + tx1 + ' ' + arcT + ', ' + tx2 + ' ' + arcT + ', ' + tx2 + ' ' + ty2
      );
    }

    var outOffset = outSlotMap.get(plan) || 0;
    var inOffset = inSlotMap.get(plan) || 0;
    var x1 = u.x + NODE_W;
    var y1 = u.y + NODE_H / 2 + outOffset;
    var x2 = v.x;
    var y2 = v.y + NODE_H / 2 + inOffset;

    if (typeof plan.corridorY === 'number' && x2 > x1) {
      var laneShift = ((plan.detourLane || 0) % 3) * 5;
      var enterX = Math.max(x1 + 30, plan.obsMinX - 16 - laneShift);
      var exitX = Math.min(x2 - 30, plan.obsMaxX + 16 + laneShift);
      if (exitX < enterX) {
        var midX = (enterX + exitX) / 2;
        enterX = midX;
        exitX = midX;
      }
      var c1 = Math.max(22, Math.min(46, (enterX - x1) * 0.56));
      var c2 = Math.max(22, Math.min(46, (x2 - exitX) * 0.56));
      var cy = plan.corridorY;
      return (
        'M ' + x1 + ' ' + y1 +
        ' C ' + (x1 + c1) + ' ' + y1 + ', ' + (enterX - c1) + ' ' + cy + ', ' + enterX + ' ' + cy +
        ' L ' + exitX + ' ' + cy +
        ' C ' + (exitX + c2) + ' ' + cy + ', ' + (x2 - c2) + ' ' + y2 + ', ' + x2 + ' ' + y2
      );
    }

    var dx = Math.max(36, Math.min(110, (x2 - x1) * 0.44));
    return (
      'M ' + x1 + ' ' + y1 +
      ' C ' + (x1 + dx) + ' ' + y1 + ', ' + (x2 - dx) + ' ' + y2 + ', ' + x2 + ' ' + y2
    );
  }

  function computeGraphLayout(services, edges) {
    if (services.length === 0) {
      return {
        nodes: [],
        edges: [],
        zones: [],
        bounds: { x: 0, y: 0, w: MIN_VIEW_W, h: MIN_VIEW_H }
      };
    }

    var incident = new Map();
    var undirectedAdj = new Map();
    services.forEach(function (s) {
      incident.set(s.id, 0);
      undirectedAdj.set(s.id, []);
    });

    edges.forEach(function (e) {
      incident.set(e.from, (incident.get(e.from) || 0) + 1);
      incident.set(e.to, (incident.get(e.to) || 0) + 1);
      if (e.from !== e.to) {
        undirectedAdj.get(e.from).push(e.to);
        undirectedAdj.get(e.to).push(e.from);
      }
    });

    var visited = new Set();
    var components = [];
    var isolated = [];

    services.forEach(function (s) {
      if ((incident.get(s.id) || 0) === 0) {
        isolated.push(s);
        return;
      }
      if (visited.has(s.id)) return;

      var queue = [s.id];
      visited.add(s.id);
      var compIds = new Set([s.id]);

      while (queue.length > 0) {
        var curr = queue.shift();
        var adj = undirectedAdj.get(curr) || [];
        for (var i = 0; i < adj.length; i++) {
          var nxt = adj[i];
          if (!visited.has(nxt)) {
            visited.add(nxt);
            compIds.add(nxt);
            queue.push(nxt);
          }
        }
      }

      var compSvcs = services.filter(function (item) { return compIds.has(item.id); });
      var compEdgs = edges.filter(function (e) { return compIds.has(e.from) && compIds.has(e.to); });
      components.push({ services: compSvcs, edges: compEdgs });
    });

    var allPlacedNodes = [];
    var nodeLayoutMap = new Map();
    var compLayouts = components.map(function (c) {
      return layoutConnectedComponent(c.services, c.edges);
    });

    var shelfTargetW = MIN_VIEW_W;
    compLayouts.forEach(function (cl) {
      if (cl.width > shelfTargetW) shelfTargetW = cl.width;
    });

    var curX = 0;
    var curY = 0;
    var rowH = 0;
    var maxContentW = 0;
    var maxContentH = 0;

    compLayouts.forEach(function (cl) {
      if (curX > 0 && curX + COMP_GAP + cl.width > shelfTargetW) {
        curX = 0;
        curY += rowH + COMP_GAP;
        rowH = 0;
      }
      var offX = curX;
      var offY = curY;

      cl.nodes.forEach(function (n) {
        n.x += offX;
        n.y += offY;
        allPlacedNodes.push(n);
        nodeLayoutMap.set(n.service.id, n);
      });

      cl.edgePlans.forEach(function (p) {
        if (typeof p.arcY === 'number') p.arcY += offY;
        if (typeof p.corridorY === 'number') p.corridorY += offY;
        if (typeof p.obsMinX === 'number') {
          p.obsMinX += offX;
          p.obsMaxX += offX;
        }
        if (typeof p.compCenterY === 'number') p.compCenterY += offY;
        p.compNodes = cl.nodes;
      });

      curX += cl.width + COMP_GAP;
      rowH = Math.max(rowH, cl.height);
      maxContentW = Math.max(maxContentW, offX + cl.width);
      maxContentH = Math.max(maxContentH, offY + cl.height);
    });

    var zones = [];

    if (isolated.length > 0) {
      var isoStartY = 0;
      var isoCols;
      if (compLayouts.length > 0) {
        var dividerY = maxContentH + 22;
        isoStartY = maxContentH + 46;
        isoCols = Math.max(2, Math.min(4, Math.floor((Math.max(maxContentW, 640) + ISO_GAP_X) / (NODE_W + ISO_GAP_X))));
        zones.push({ y: dividerY, label: '独立节点（无连线关系）' });
      } else {
        var count = isolated.length;
        isoCols = count <= 2 ? count : (count <= 6 ? 3 : 4);
      }

      isolated.forEach(function (svc, idx) {
        var c = idx % isoCols;
        var r = Math.floor(idx / isoCols);
        var nx = c * (NODE_W + ISO_GAP_X);
        var ny = isoStartY + r * (NODE_H + ISO_GAP_Y);
        var nodeObj = {
          service: svc,
          x: nx,
          y: ny,
          col: c,
          row: r
        };
        allPlacedNodes.push(nodeObj);
        nodeLayoutMap.set(svc.id, nodeObj);
        maxContentW = Math.max(maxContentW, nx + NODE_W);
        maxContentH = Math.max(maxContentH, ny + NODE_H);
      });
    }

    var allPlans = [];
    compLayouts.forEach(function (cl) {
      cl.edgePlans.forEach(function (p) { allPlans.push(p); });
    });

    var outGroups = new Map();
    var inGroups = new Map();
    allPlans.forEach(function (p) {
      if (p.kind !== 'forward') return;
      if (!outGroups.has(p.edge.from)) outGroups.set(p.edge.from, []);
      if (!inGroups.has(p.edge.to)) inGroups.set(p.edge.to, []);
      outGroups.get(p.edge.from).push(p);
      inGroups.get(p.edge.to).push(p);
    });

    var outSlotMap = new Map();
    var inSlotMap = new Map();

    outGroups.forEach(function (list) {
      if (list.length <= 1) return;
      list.sort(function (a, b) {
        var ay = typeof a.corridorY === 'number' ? a.corridorY : (nodeLayoutMap.get(a.edge.to).y + NODE_H / 2);
        var by = typeof b.corridorY === 'number' ? b.corridorY : (nodeLayoutMap.get(b.edge.to).y + NODE_H / 2);
        return ay - by;
      });
      var step = Math.min(14, 36 / (list.length - 1));
      list.forEach(function (p, i) {
        outSlotMap.set(p, (i - (list.length - 1) / 2) * step);
      });
    });

    inGroups.forEach(function (list) {
      if (list.length <= 1) return;
      list.sort(function (a, b) {
        var ay = typeof a.corridorY === 'number' ? a.corridorY : (nodeLayoutMap.get(a.edge.from).y + NODE_H / 2);
        var by = typeof b.corridorY === 'number' ? b.corridorY : (nodeLayoutMap.get(b.edge.from).y + NODE_H / 2);
        return ay - by;
      });
      var step = Math.min(14, 36 / (list.length - 1));
      list.forEach(function (p, i) {
        inSlotMap.set(p, (i - (list.length - 1) / 2) * step);
      });
    });

    var renderedEdges = allPlans.map(function (p) {
      return {
        from: p.edge.from,
        to: p.edge.to,
        source: p.edge.source,
        path: buildEdgePath(p, nodeLayoutMap, p.compNodes || [], outSlotMap, inSlotMap)
      };
    });

    var minX = Infinity;
    var minY = Infinity;
    var maxX = -Infinity;
    var maxY = -Infinity;

    allPlacedNodes.forEach(function (n) {
      if (n.x < minX) minX = n.x;
      if (n.y < minY) minY = n.y;
      if (n.x + NODE_W > maxX) maxX = n.x + NODE_W;
      if (n.y + NODE_H > maxY) maxY = n.y + NODE_H;
    });

    zones.forEach(function (z) {
      z.width = Math.max(maxContentW, 420);
      if (0 < minX) minX = 0;
      if (z.width > maxX) maxX = z.width;
      if (z.y - 4 < minY) minY = z.y - 4;
      if (z.y + 20 > maxY) maxY = z.y + 20;
    });

    allPlans.forEach(function (p) {
      var u = nodeLayoutMap.get(p.edge.from);
      var v = nodeLayoutMap.get(p.edge.to);
      if (!u || !v) return;
      if (typeof p.corridorY === 'number') {
        if (p.corridorY - 6 < minY) minY = p.corridorY - 6;
        if (p.corridorY + 6 > maxY) maxY = p.corridorY + 6;
      }
      if (p.kind === 'back-top' && typeof p.arcY === 'number') {
        var arcT = Math.min(p.arcY, u.y - 24, v.y - 24);
        if (arcT - 6 < minY) minY = arcT - 6;
      }
      if (p.kind === 'back-bottom' && typeof p.arcY === 'number') {
        var arcB = Math.max(p.arcY, u.y + NODE_H + 24, v.y + NODE_H + 24);
        if (arcB + 6 > maxY) maxY = arcB + 6;
      }
      if (p.kind === 'same-col') {
        var bulge = Math.max(u.x + NODE_W, v.x + NODE_W) + 34 + (p.lane || 0) * 14;
        if (bulge + 6 > maxX) maxX = bulge + 6;
      }
      if (p.kind === 'self') {
        if (u.y - 26 < minY) minY = u.y - 26;
        if (u.x + NODE_W + 28 > maxX) maxX = u.x + NODE_W + 28;
      }
    });

    if (!Number.isFinite(minX)) {
      minX = 0;
      minY = 0;
      maxX = maxContentW;
      maxY = maxContentH;
    }

    var contentW = Math.max(1, maxX - minX);
    var contentH = Math.max(1, maxY - minY);
    var rawW = contentW + CANVAS_PAD * 2;
    var rawH = contentH + CANVAS_PAD * 2;
    var viewW = Math.max(MIN_VIEW_W, rawW);
    var viewH = Math.max(MIN_VIEW_H, rawH);
    var viewX = minX - CANVAS_PAD - (viewW - rawW) / 2;
    var viewY = minY - CANVAS_PAD - (viewH - rawH) / 2;

    return {
      nodes: allPlacedNodes,
      edges: renderedEdges,
      zones: zones,
      bounds: { x: viewX, y: viewY, w: viewW, h: viewH }
    };
  }

  /* ---------- Camera / ViewBox Control ---------- */

  function isNarrowViewport() {
    var winW = window.innerWidth || document.documentElement.clientWidth || 1280;
    return winW <= NARROW_BREAKPOINT;
  }

  function getSvgViewportSize() {
    var rect = dom.svg ? dom.svg.getBoundingClientRect() : null;
    if (rect && rect.width > 20 && rect.height > 20) {
      return { w: rect.width, h: rect.height };
    }
    var winW = window.innerWidth || document.documentElement.clientWidth || 390;
    var narrow = winW <= NARROW_BREAKPOINT;
    return {
      w: Math.max(260, winW - (narrow ? 22 : 410)),
      h: narrow ? 300 : 420
    };
  }

  function getReadableZoom() {
    if (!state.layout) return 1;
    var b = state.layout.bounds;
    var vp = getSvgViewportSize();
    var baseScale = Math.min(vp.w / b.w, vp.h / b.h);
    if (!(baseScale > 0)) return 1;
    var targetScale = MIN_SCREEN_TITLE_PX / NODE_TITLE_SVG_PX;
    return Math.max(1, Math.min(10, targetScale / baseScale));
  }

  function findMiddleFocusPoint(layout) {
    var b = layout.bounds;
    if (!layout.nodes || layout.nodes.length === 0) {
      return { x: b.x + b.w / 2, y: b.y + b.h / 2 };
    }

    var degMap = new Map();
    for (var i = 0; i < state.edges.length; i++) {
      var e = state.edges[i];
      degMap.set(e.from, (degMap.get(e.from) || 0) + 1);
      degMap.set(e.to, (degMap.get(e.to) || 0) + 1);
    }

    var connectedNodes = layout.nodes.filter(function (n) {
      return (degMap.get(n.service.id) || 0) > 0;
    });
    var pool = connectedNodes.length > 0 ? connectedNodes : layout.nodes;

    var colBuckets = new Map();
    for (var j = 0; j < pool.length; j++) {
      var nd = pool[j];
      var key = Math.round(nd.x);
      if (!colBuckets.has(key)) colBuckets.set(key, []);
      colBuckets.get(key).push(nd);
    }

    var xKeys = Array.from(colBuckets.keys()).sort(function (a, bVal) { return a - bVal; });
    var chosenGroup = pool;
    if (xKeys.length > 0) {
      var midLow = Math.floor((xKeys.length - 1) / 2);
      var midHigh = Math.ceil((xKeys.length - 1) / 2);
      var g0 = colBuckets.get(xKeys[midLow]);
      if (midHigh === midLow) {
        chosenGroup = g0;
      } else {
        var g1 = colBuckets.get(xKeys[midHigh]);
        var deg0 = 0;
        var deg1 = 0;
        for (var a = 0; a < g0.length; a++) deg0 += (degMap.get(g0[a].service.id) || 0);
        for (var c = 0; c < g1.length; c++) deg1 += (degMap.get(g1[c].service.id) || 0);
        chosenGroup = (g1.length > g0.length || (g1.length === g0.length && deg1 > deg0)) ? g1 : g0;
      }
    }

    var gMinX = Infinity;
    var gMaxX = -Infinity;
    var gMinY = Infinity;
    var gMaxY = -Infinity;
    for (var k = 0; k < chosenGroup.length; k++) {
      var item = chosenGroup[k];
      if (item.x < gMinX) gMinX = item.x;
      if (item.x + NODE_W > gMaxX) gMaxX = item.x + NODE_W;
      if (item.y < gMinY) gMinY = item.y;
      if (item.y + NODE_H > gMaxY) gMaxY = item.y + NODE_H;
    }

    return {
      x: (gMinX + gMaxX) / 2,
      y: (gMinY + gMaxY) / 2
    };
  }

  function applyCamera() {
    if (!state.layout) return;
    var b = state.layout.bounds;
    var z = state.camera.zoom;
    var vw = b.w / z;
    var vh = b.h / z;
    var vx = b.x + (b.w - vw) / 2 + state.camera.panX;
    var vy = b.y + (b.h - vh) / 2 + state.camera.panY;
    dom.svg.setAttribute('viewBox', vx.toFixed(1) + ' ' + vy.toFixed(1) + ' ' + vw.toFixed(1) + ' ' + vh.toFixed(1));
    dom.graphViewport.classList.toggle('is-zoomed', z > 1.02 || Math.abs(state.camera.panX) > 2 || Math.abs(state.camera.panY) > 2);
  }

  function applyDefaultCamera() {
    if (!state.layout || !state.layout.nodes || state.layout.nodes.length === 0 || !isNarrowViewport()) {
      state.camera.zoom = 1;
      state.camera.panX = 0;
      state.camera.panY = 0;
      applyCamera();
      return;
    }

    var b = state.layout.bounds;
    var focus = findMiddleFocusPoint(state.layout);
    state.camera.zoom = getReadableZoom();
    state.camera.panX = focus.x - (b.x + b.w / 2);
    state.camera.panY = focus.y - (b.y + b.h / 2);
    applyCamera();
  }

  function findLayoutNode(serviceId) {
    if (!state.layout || !serviceId) return null;
    var list = state.layout.nodes;
    for (var i = 0; i < list.length; i++) {
      if (list[i].service.id === serviceId) return list[i];
    }
    return null;
  }

  function ensureServiceVisible(serviceId) {
    var node = findLayoutNode(serviceId);
    if (!node) return;

    var b = state.layout.bounds;
    var zoomChanged = false;
    if (isNarrowViewport()) {
      var minZoom = getReadableZoom();
      if (state.camera.zoom < minZoom - 0.02) {
        state.camera.zoom = minZoom;
        zoomChanged = true;
      }
    }

    var vp = getSvgViewportSize();
    var z = state.camera.zoom;
    var vw = b.w / z;
    var vh = b.h / z;
    var pxPerUnit = Math.min(vp.w / vw, vp.h / vh);
    var visW = pxPerUnit > 0 ? (vp.w / pxPerUnit) : vw;
    var visH = pxPerUnit > 0 ? (vp.h / pxPerUnit) : vh;

    var centerX = b.x + b.w / 2 + state.camera.panX;
    var centerY = b.y + b.h / 2 + state.camera.panY;
    var padX = Math.min(20, Math.max(6, (visW - NODE_W) / 2));
    var padY = Math.min(16, Math.max(6, (visH - NODE_H) / 2));

    var outOfView =
      (node.x - padX < centerX - visW / 2) ||
      (node.x + NODE_W + padX > centerX + visW / 2) ||
      (node.y - padY < centerY - visH / 2) ||
      (node.y + NODE_H + padY > centerY + visH / 2);

    if (zoomChanged || outOfView) {
      state.camera.panX = (node.x + NODE_W / 2) - (b.x + b.w / 2);
      state.camera.panY = (node.y + NODE_H / 2) - (b.y + b.h / 2);
      applyCamera();
    }
  }

  function resetCamera() {
    state.userAdjustedCamera = true;
    state.camera.zoom = 1;
    state.camera.panX = 0;
    state.camera.panY = 0;
    applyCamera();
  }

  function stepZoom(factor) {
    state.userAdjustedCamera = true;
    var maxZoom = Math.max(4.5, getReadableZoom() * 1.8);
    var next = Math.max(0.55, Math.min(maxZoom, state.camera.zoom * factor));
    state.camera.zoom = next;
    applyCamera();
  }

  /* ---------- Filtering & Focus Resolution ---------- */

  function matchesFilters(svc) {
    if (state.statusFilter !== 'all' && svc.status !== state.statusFilter) {
      return false;
    }
    if (state.providerFilter !== 'all' && svc.provider !== state.providerFilter) {
      return false;
    }
    if (state.searchQuery) {
      var q = state.searchQuery.toLowerCase();
      var provLabel = getProviderLabel(svc.provider, true).toLowerCase();
      var statusText = (STATUS_LABEL[svc.status] || '').toLowerCase();
      var haystack = [
        svc.name,
        svc.id,
        svc.desc,
        svc.provider,
        provLabel,
        svc.path,
        svc.listen,
        svc.check,
        statusText
      ].join('\n').toLowerCase();
      if (haystack.indexOf(q) === -1) return false;
    }
    return true;
  }

  function hasActiveFilter() {
    return Boolean(state.searchQuery) || state.statusFilter !== 'all' || state.providerFilter !== 'all';
  }

  function captureActiveServiceFocus() {
    var active = document.activeElement;
    if (!active || !active.dataset || !active.dataset.serviceId) return null;
    if (dom.graphNodes.contains(active)) {
      return { zone: 'graph', id: active.dataset.serviceId };
    }
    if (dom.serviceTbody.contains(active)) {
      return { zone: 'table', id: active.dataset.serviceId };
    }
    return null;
  }

  function restoreActiveServiceFocus(saved) {
    if (!saved) return;
    var container = saved.zone === 'graph' ? dom.graphNodes : dom.serviceTbody;
    var children = container.children;
    for (var i = 0; i < children.length; i++) {
      if (children[i].dataset && children[i].dataset.serviceId === saved.id) {
        children[i].focus({ preventScroll: true });
        return;
      }
    }
  }

  /* ---------- Rendering ---------- */

  function renderHeaderAndBanners() {
    dom.demoBadge.hidden = !state.demo;
    dom.demoBanner.hidden = !state.demo;

    if (state.errorMsg) {
      dom.errorBanner.hidden = false;
      dom.errorMessage.textContent = state.errorMsg;
    } else {
      dom.errorBanner.hidden = true;
    }

    if (!state.hasLoaded) {
      dom.metricTotal.textContent = '--';
      dom.metricUp.textContent = '--';
      dom.metricDown.textContent = '--';
      dom.metricUnknown.textContent = '--';
      return;
    }

    var up = 0;
    var down = 0;
    var unknown = 0;
    for (var i = 0; i < state.services.length; i++) {
      var st = state.services[i].status;
      if (st === 'up') up++;
      else if (st === 'down') down++;
      else unknown++;
    }

    dom.metricTotal.textContent = String(state.services.length);
    dom.metricUp.textContent = String(up);
    dom.metricDown.textContent = String(down);
    dom.metricUnknown.textContent = String(unknown);

    var genInfo = state.generatedAt ? formatTimestamp(state.generatedAt) : null;
    if (state.isFetching) {
      dom.syncStatus.textContent = '正在同步数据…';
    } else if (state.errorMsg && state.lastSuccessAt) {
      dom.syncStatus.textContent = '同步失败 · 保留 ' + formatClock(state.lastSuccessAt) + ' 快照';
    } else if (genInfo && !genInfo.empty) {
      var stamp = genInfo.abs ? genInfo.abs.slice(11) : genInfo.rel;
      dom.syncStatus.textContent = '快照 ' + stamp + ' · 15s 自动刷新';
    } else if (state.lastSuccessAt) {
      dom.syncStatus.textContent = '同步于 ' + formatClock(state.lastSuccessAt) + ' · 15s 自动刷新';
    } else {
      dom.syncStatus.textContent = '等待同步';
    }
  }

  function renderGraph() {
    dom.graphMeta.textContent = state.services.length + ' 节点 · ' + state.edges.length + ' 连线';
    dom.btnClearFocus.hidden = !state.selectedId;

    if (!state.hasLoaded) {
      dom.graphOverlay.hidden = false;
      if (state.errorMsg) {
        dom.graphOverlayTitle.textContent = '暂无法加载服务拓扑';
        dom.graphOverlayDesc.textContent = state.errorMsg;
      } else {
        dom.graphOverlayTitle.textContent = '正在读取服务拓扑…';
        dom.graphOverlayDesc.textContent = '请求接口 GET /api/v1/map';
      }
      dom.graphZones.replaceChildren();
      dom.graphEdges.replaceChildren();
      dom.graphNodes.replaceChildren();
      return;
    }

    if (state.services.length === 0) {
      dom.graphOverlay.hidden = false;
      dom.graphOverlayTitle.textContent = '当前暂无服务节点';
      dom.graphOverlayDesc.textContent = '接口返回空服务列表，待服务上报或配置后将自动呈现有向拓扑。';
      dom.graphZones.replaceChildren();
      dom.graphEdges.replaceChildren();
      dom.graphNodes.replaceChildren();
      return;
    }

    dom.graphOverlay.hidden = true;

    var zonesFrag = document.createDocumentFragment();
    for (var z = 0; z < state.layout.zones.length; z++) {
      var zone = state.layout.zones[z];
      zonesFrag.appendChild(makeSvg('line', {
        x1: 0,
        y1: zone.y,
        x2: zone.width,
        y2: zone.y,
        'class': 'zone-line'
      }));
      var zText = makeSvg('text', {
        x: 2,
        y: zone.y + 15,
        'class': 'zone-label'
      });
      zText.textContent = zone.label;
      zonesFrag.appendChild(zText);
    }
    dom.graphZones.replaceChildren(zonesFrag);

    var edgesFrag = document.createDocumentFragment();
    for (var i = 0; i < state.layout.edges.length; i++) {
      var edge = state.layout.edges[i];
      var normSrc = SOURCE_LABEL[edge.source] ? edge.source : 'reported';
      var gEdge = makeSvg('g', {
        'class': 'graph-edge edge-' + normSrc
      });
      gEdge.dataset.from = edge.from;
      gEdge.dataset.to = edge.to;

      var fromSvc = state.serviceMap.get(edge.from);
      var toSvc = state.serviceMap.get(edge.to);
      var edgeTitle = makeSvg('title');
      edgeTitle.textContent =
        (fromSvc ? fromSvc.name : edge.from) + ' → ' +
        (toSvc ? toSvc.name : edge.to) + ' (' + SOURCE_LABEL[normSrc] + ')';
      gEdge.appendChild(edgeTitle);

      if (normSrc === 'both') {
        gEdge.appendChild(makeSvg('path', {
          d: edge.path,
          'class': 'edge-halo'
        }));
      }

      gEdge.appendChild(makeSvg('path', {
        d: edge.path,
        'class': 'edge-path',
        'marker-end': 'url(#arrow-' + normSrc + ')'
      }));

      edgesFrag.appendChild(gEdge);
    }
    dom.graphEdges.replaceChildren(edgesFrag);

    var nodesFrag = document.createDocumentFragment();
    for (var j = 0; j < state.layout.nodes.length; j++) {
      var n = state.layout.nodes[j];
      var svc = n.service;
      var gNode = makeSvg('g', {
        transform: 'translate(' + n.x.toFixed(1) + ' ' + n.y.toFixed(1) + ')',
        'class': 'graph-node status-' + svc.status,
        tabindex: '0',
        role: 'button',
        'aria-label': svc.name + '，状态' + (STATUS_LABEL[svc.status] || '未知') + '，平台 ' + getProviderLabel(svc.provider, false)
      });
      gNode.dataset.serviceId = svc.id;

      var tipLines = [
        svc.name + (svc.id !== svc.name ? ' (' + svc.id + ')' : ''),
        '状态：' + (STATUS_LABEL[svc.status] || '未知'),
        '平台：' + getProviderLabel(svc.provider, true)
      ];
      if (svc.listen) tipLines.push('监听：' + svc.listen);
      if (svc.desc) tipLines.push('描述：' + svc.desc);
      var titleEl = makeSvg('title');
      titleEl.textContent = tipLines.join('\n');
      gNode.appendChild(titleEl);

      gNode.appendChild(makeSvg('rect', {
        x: 0,
        y: 0,
        width: NODE_W,
        height: NODE_H,
        rx: 8,
        'class': 'node-card'
      }));

      gNode.appendChild(makeSvg('rect', {
        x: 0,
        y: 11,
        width: 3.6,
        height: NODE_H - 22,
        rx: 1.8,
        'class': 'node-accent-' + svc.status
      }));

      var inner = makeSvg('svg', {
        x: 11,
        y: 7,
        width: NODE_W - 21,
        height: NODE_H - 14,
        overflow: 'hidden'
      });

      inner.appendChild(makeSvg('circle', {
        cx: 5,
        cy: 12,
        r: 3.8,
        'class': 'node-accent-' + svc.status
      }));

      var titleClip = makeSvg('svg', {
        x: 14,
        y: 0,
        width: 122,
        height: 24,
        overflow: 'hidden'
      });
      var nameText = makeSvg('text', {
        x: 0,
        y: 16,
        'class': 'node-title'
      });
      nameText.textContent = truncateVisual(svc.name, 13.4);
      titleClip.appendChild(nameText);
      inner.appendChild(titleClip);

      var stText = makeSvg('text', {
        x: NODE_W - 23,
        y: 16,
        'text-anchor': 'end',
        'class': 'node-status-' + svc.status
      });
      stText.textContent = STATUS_LABEL[svc.status] || '未知';
      inner.appendChild(stText);

      var subParts = [];
      if (svc.provider) subParts.push(getProviderLabel(svc.provider, false));
      if (svc.listen) subParts.push(svc.listen);
      else if (svc.path) subParts.push(svc.path);
      else subParts.push(svc.id);

      var subText = makeSvg('text', {
        x: 2,
        y: 38,
        'class': 'node-sub'
      });
      subText.textContent = truncateVisual(subParts.join(' · '), 24);
      inner.appendChild(subText);

      gNode.appendChild(inner);
      nodesFrag.appendChild(gNode);
    }
    dom.graphNodes.replaceChildren(nodesFrag);

    if (state.needsDefaultCamera) {
      state.needsDefaultCamera = false;
      state.userAdjustedCamera = false;
      state.lastNarrowMode = isNarrowViewport();
      applyDefaultCamera();
      if (state.selectedId) {
        ensureServiceVisible(state.selectedId);
      }
    } else {
      applyCamera();
    }
    updateGraphFocusClasses();
  }

  function updateGraphFocusClasses() {
    var sel = state.selectedId;
    dom.btnClearFocus.hidden = !sel;

    var neighborIds = new Set();
    var edgeEls = dom.graphEdges.children;
    for (var i = 0; i < edgeEls.length; i++) {
      var eEl = edgeEls[i];
      var from = eEl.dataset.from;
      var to = eEl.dataset.to;
      var connected = Boolean(sel) && (from === sel || to === sel);
      if (connected) {
        neighborIds.add(from);
        neighborIds.add(to);
      }
      eEl.classList.toggle('is-focused', connected);
      eEl.classList.toggle('is-dimmed', Boolean(sel) && !connected);
    }

    var filterActive = !sel && hasActiveFilter();
    var nodeEls = dom.graphNodes.children;
    for (var j = 0; j < nodeEls.length; j++) {
      var nEl = nodeEls[j];
      var id = nEl.dataset.serviceId;
      var svc = state.serviceMap.get(id);
      var isSelected = Boolean(sel) && id === sel;
      var isNeighbor = Boolean(sel) && !isSelected && neighborIds.has(id);
      var dimmed = false;

      if (sel) {
        dimmed = !isSelected && !isNeighbor;
      } else if (filterActive && svc) {
        dimmed = !matchesFilters(svc);
      }

      nEl.classList.toggle('is-selected', isSelected);
      nEl.classList.toggle('is-neighbor', isNeighbor);
      nEl.classList.toggle('is-dimmed', dimmed);
      nEl.setAttribute('aria-pressed', isSelected ? 'true' : 'false');
    }
  }

  function buildDossierField(label, value, opts) {
    var options = opts || {};
    var box = makeEl('div', 'dossier-field' + (options.wide ? ' is-wide' : ''));
    box.appendChild(makeEl('span', 'field-label', label));

    var isEmpty = !value;
    var valClasses = ['field-value'];
    if (options.mono && !isEmpty) valClasses.push('is-mono');
    if (isEmpty) valClasses.push('is-empty');

    box.appendChild(makeEl('span', valClasses.join(' '), isEmpty ? (options.emptyText || '未提供') : value));
    if (options.sub) {
      box.appendChild(makeEl('span', 'field-sub', options.sub));
    }
    return box;
  }

  function buildRelationSection(title, items, emptyText) {
    var sec = makeEl('div', 'rel-section');
    var header = makeEl('div', 'rel-header');
    header.appendChild(makeEl('span', '', title));
    header.appendChild(makeEl('span', 'rel-count', String(items.length)));
    sec.appendChild(header);

    if (items.length === 0) {
      sec.appendChild(makeEl('div', 'rel-empty', emptyText));
      return sec;
    }

    var list = makeEl('div', 'rel-list');
    items.forEach(function (item) {
      var target = item.service;
      var btn = makeEl('button', 'rel-btn');
      btn.type = 'button';
      btn.dataset.targetId = target.id;
      btn.setAttribute('aria-label', '聚焦服务 ' + target.name);

      var left = makeEl('span', 'rel-btn-main');
      var dot = makeEl('span', 'status-dot dot-' + target.status);
      dot.setAttribute('aria-hidden', 'true');
      left.appendChild(dot);
      left.appendChild(makeEl('span', 'rel-btn-name', target.name));
      btn.appendChild(left);

      btn.appendChild(makeSourceTag(item.source));
      list.appendChild(btn);
    });
    sec.appendChild(list);
    return sec;
  }

  function renderDossier() {
    var selSvc = state.selectedId ? state.serviceMap.get(state.selectedId) : null;
    dom.btnDossierClose.hidden = !selSvc;

    if (!state.hasLoaded) {
      dom.dossierHeading.textContent = '服务档案';
      var waitMsg = makeEl('div', 'rel-empty', state.errorMsg ? '等待接口恢复后展示服务详情。' : '正在加载服务档案…');
      dom.dossierContent.replaceChildren(waitMsg);
      return;
    }

    if (!selSvc) {
      dom.dossierHeading.textContent = '拓扑概览';
      var wrap = makeEl('div', 'overview-box');
      wrap.appendChild(makeEl('p', 'overview-note', '点击左侧拓扑节点或下方服务清单行，可聚焦该服务的上下游链路并查看完整档案。'));

      var declaredCnt = 0;
      var reportedCnt = 0;
      var bothCnt = 0;
      state.edges.forEach(function (e) {
        if (e.source === 'declared') declaredCnt++;
        else if (e.source === 'both') bothCnt++;
        else reportedCnt++;
      });

      var genTime = state.generatedAt ? formatTimestamp(state.generatedAt) : { empty: true, rel: '未提供', abs: '' };
      var grid = makeEl('div', 'dossier-grid');
      grid.appendChild(buildDossierField('数据生成时间', genTime.empty ? '' : (genTime.abs || genTime.rel), {
        wide: true,
        mono: Boolean(genTime.abs),
        sub: (!genTime.empty && genTime.abs) ? genTime.rel : '',
        emptyText: '接口未返回时间'
      }));
      grid.appendChild(buildDossierField('声明连线', declaredCnt + ' 条'));
      grid.appendChild(buildDossierField('上报连线', reportedCnt + ' 条'));
      grid.appendChild(buildDossierField('双重确认 (声明+上报)', bothCnt + ' 条', { wide: true }));
      wrap.appendChild(grid);

      var downServices = state.services.filter(function (s) { return s.status === 'down'; });
      if (downServices.length > 0) {
        var downItems = downServices.map(function (s) {
          return { service: s, source: 'reported' };
        });
        var alertSec = makeEl('div', 'rel-section');
        var alertHdr = makeEl('div', 'rel-header');
        alertHdr.appendChild(makeEl('span', '', '异常服务快速定位'));
        alertHdr.appendChild(makeEl('span', 'rel-count', String(downItems.length)));
        alertSec.appendChild(alertHdr);

        var alertList = makeEl('div', 'rel-list');
        downServices.forEach(function (s) {
          var btn = makeEl('button', 'rel-btn');
          btn.type = 'button';
          btn.dataset.targetId = s.id;
          var left = makeEl('span', 'rel-btn-main');
          left.appendChild(makeEl('span', 'status-dot dot-down'));
          left.appendChild(makeEl('span', 'rel-btn-name', s.name));
          btn.appendChild(left);
          btn.appendChild(makeEl('span', 'provider-tag', getProviderLabel(s.provider, false)));
          alertList.appendChild(btn);
        });
        alertSec.appendChild(alertList);
        wrap.appendChild(alertSec);
      }

      dom.dossierContent.replaceChildren(wrap);
      return;
    }

    dom.dossierHeading.textContent = '服务档案';
    var frag = document.createDocumentFragment();

    var hero = makeEl('div', 'dossier-hero');
    var titleRow = makeEl('div', 'dossier-title-row');
    titleRow.appendChild(makeEl('h3', 'dossier-name', selSvc.name));
    titleRow.appendChild(makeStatusBadge(selSvc.status));
    hero.appendChild(titleRow);
    hero.appendChild(makeEl('span', 'dossier-id', 'ID: ' + selSvc.id));

    if (selSvc.desc) {
      hero.appendChild(makeEl('p', 'dossier-desc', selSvc.desc));
    } else {
      hero.appendChild(makeEl('p', 'dossier-desc is-muted', '暂无服务描述'));
    }
    frag.appendChild(hero);

    var seenTime = formatTimestamp(selSvc.lastSeen);
    var checkedTime = formatTimestamp(selSvc.lastChecked);

    var metaGrid = makeEl('div', 'dossier-grid');
    metaGrid.appendChild(buildDossierField('部署平台', selSvc.provider ? getProviderLabel(selSvc.provider, true) : ''));
    metaGrid.appendChild(buildDossierField('探活方式', selSvc.check ? getCheckLabel(selSvc.check, true) : ''));
    metaGrid.appendChild(buildDossierField('监听接口', selSvc.listen, { mono: true, wide: true }));
    metaGrid.appendChild(buildDossierField('部署路径', selSvc.path, { mono: true, wide: true }));
    metaGrid.appendChild(buildDossierField('最近成功心跳 / 探活', seenTime.empty ? '' : seenTime.rel, {
      sub: seenTime.abs,
      emptyText: '暂无记录'
    }));
    metaGrid.appendChild(buildDossierField('最近探测时间', checkedTime.empty ? '' : checkedTime.rel, {
      sub: checkedTime.abs,
      emptyText: '暂无记录'
    }));
    frag.appendChild(metaGrid);

    var upstream = [];
    var downstream = [];
    state.edges.forEach(function (e) {
      if (e.to === selSvc.id && state.serviceMap.has(e.from)) {
        upstream.push({ service: state.serviceMap.get(e.from), source: e.source });
      }
      if (e.from === selSvc.id && state.serviceMap.has(e.to)) {
        downstream.push({ service: state.serviceMap.get(e.to), source: e.source });
      }
    });

    frag.appendChild(buildRelationSection('上游来源（入向 → 当前）', upstream, '无上游依赖来源'));
    frag.appendChild(buildRelationSection('下游目标（当前 → 出向）', downstream, '无下游依赖目标'));

    dom.dossierContent.replaceChildren(frag);
  }

  function renderInventory() {
    if (!state.hasLoaded) {
      dom.inventoryCount.textContent = '0 项';
      dom.serviceTbody.replaceChildren();
      dom.inventoryEmpty.hidden = false;
      var msg = makeEl('p', 'inventory-empty-text', state.errorMsg ? '数据加载失败，请点击顶部重试或刷新按钮。' : '正在加载服务清单…');
      dom.inventoryEmpty.replaceChildren(msg);
      return;
    }

    var filtered = state.services.filter(matchesFilters);
    if (hasActiveFilter()) {
      dom.inventoryCount.textContent = '匹配 ' + filtered.length + ' / ' + state.services.length + ' 项';
    } else {
      dom.inventoryCount.textContent = '共 ' + state.services.length + ' 项';
    }

    if (filtered.length === 0) {
      dom.serviceTbody.replaceChildren();
      dom.inventoryEmpty.hidden = false;
      dom.inventoryEmpty.replaceChildren();

      if (state.services.length === 0) {
        dom.inventoryEmpty.appendChild(makeEl('p', 'inventory-empty-text', '当前没有任何服务记录。'));
      } else {
        dom.inventoryEmpty.appendChild(makeEl('p', 'inventory-empty-text', '没有匹配当前搜索或筛选条件的服务。'));
        var resetBtn = makeEl('button', 'btn btn-sm btn-ghost', '重置筛选条件');
        resetBtn.type = 'button';
        resetBtn.addEventListener('click', clearAllFilters);
        dom.inventoryEmpty.appendChild(resetBtn);
      }
      return;
    }

    dom.inventoryEmpty.hidden = true;
    var frag = document.createDocumentFragment();

    for (var i = 0; i < filtered.length; i++) {
      var svc = filtered[i];
      var isSel = state.selectedId === svc.id;
      var tr = makeEl('tr', 'service-row' + (isSel ? ' is-selected' : ''));
      tr.tabIndex = 0;
      tr.dataset.serviceId = svc.id;
      if (isSel) {
        tr.setAttribute('aria-current', 'true');
      }

      // 1. Name
      var tdName = makeEl('td', 'col-name');
      tdName.setAttribute('data-label', '服务名称');
      var nameWrap = makeEl('div', 'cell-name-wrap');
      nameWrap.appendChild(makeEl('span', 'cell-name', svc.name));
      if (svc.id !== svc.name) {
        nameWrap.appendChild(makeEl('span', 'cell-id', svc.id));
      }
      tdName.appendChild(nameWrap);
      tr.appendChild(tdName);

      // 2. Desc
      var tdDesc = makeEl('td', 'col-desc');
      tdDesc.setAttribute('data-label', '描述');
      if (svc.desc) {
        var descSpan = makeEl('span', 'cell-desc', svc.desc);
        descSpan.title = svc.desc;
        tdDesc.appendChild(descSpan);
      } else {
        tdDesc.appendChild(makeEl('span', 'cell-empty', '—'));
      }
      tr.appendChild(tdDesc);

      // 3. Provider
      var tdProv = makeEl('td', 'col-provider');
      tdProv.setAttribute('data-label', '部署平台');
      if (svc.provider) {
        tdProv.appendChild(makeEl('span', 'provider-tag', getProviderLabel(svc.provider, false)));
      } else {
        tdProv.appendChild(makeEl('span', 'cell-empty', '—'));
      }
      tr.appendChild(tdProv);

      // 4. Path
      var tdPath = makeEl('td', 'col-path');
      tdPath.setAttribute('data-label', '部署路径');
      if (svc.path) {
        var pathCode = makeEl('code', 'cell-mono', svc.path);
        pathCode.title = svc.path;
        tdPath.appendChild(pathCode);
      } else {
        tdPath.appendChild(makeEl('span', 'cell-empty', '—'));
      }
      tr.appendChild(tdPath);

      // 5. Listen
      var tdListen = makeEl('td', 'col-listen');
      tdListen.setAttribute('data-label', '监听接口');
      if (svc.listen) {
        var listenCode = makeEl('code', 'cell-mono', svc.listen);
        listenCode.title = svc.listen;
        tdListen.appendChild(listenCode);
      } else {
        tdListen.appendChild(makeEl('span', 'cell-empty', '—'));
      }
      tr.appendChild(tdListen);

      // 6. Status
      var tdStatus = makeEl('td', 'col-status');
      tdStatus.setAttribute('data-label', '状态');
      var stWrap = makeEl('div', 'cell-status-wrap');
      stWrap.appendChild(makeStatusBadge(svc.status));
      if (svc.check) {
        stWrap.appendChild(makeEl('span', 'cell-check-hint', getCheckLabel(svc.check, false)));
      }
      tdStatus.appendChild(stWrap);
      tr.appendChild(tdStatus);

      // 7. LastSeen / LastChecked
      var tdTime = makeEl('td', 'col-time');
      tdTime.setAttribute('data-label', '最近心跳 / 探活');
      var seen = formatTimestamp(svc.lastSeen);
      var checked = formatTimestamp(svc.lastChecked);

      if (!seen.empty) {
        var timeBox = makeEl('div', 'cell-time-wrap');
        timeBox.appendChild(makeEl('span', 'cell-time-rel', seen.rel));
        if (seen.abs) {
          timeBox.appendChild(makeEl('span', 'cell-time-abs', seen.abs));
        }
        tdTime.appendChild(timeBox);
      } else if (!checked.empty) {
        var chkBox = makeEl('div', 'cell-time-wrap');
        chkBox.appendChild(makeEl('span', 'cell-time-rel cell-empty', '未成功 (探测 ' + checked.rel + ')'));
        if (checked.abs) {
          chkBox.appendChild(makeEl('span', 'cell-time-abs', checked.abs));
        }
        tdTime.appendChild(chkBox);
      } else {
        tdTime.appendChild(makeEl('span', 'cell-empty', '—'));
      }
      tr.appendChild(tdTime);

      frag.appendChild(tr);
    }

    dom.serviceTbody.replaceChildren(frag);
  }

  function updateInventorySelectionClasses() {
    var rows = dom.serviceTbody.children;
    for (var i = 0; i < rows.length; i++) {
      var row = rows[i];
      var isSel = Boolean(state.selectedId) && row.dataset.serviceId === state.selectedId;
      row.classList.toggle('is-selected', isSel);
      if (isSel) {
        row.setAttribute('aria-current', 'true');
      } else {
        row.removeAttribute('aria-current');
      }
    }
  }

  function renderAll() {
    var savedFocus = captureActiveServiceFocus();
    renderHeaderAndBanners();
    renderGraph();
    renderDossier();
    renderInventory();
    restoreActiveServiceFocus(savedFocus);
  }

  /* ---------- Actions & State Updates ---------- */

  function selectService(serviceId, toggleIfSame) {
    if (!serviceId || !state.serviceMap.has(serviceId)) {
      state.selectedId = null;
    } else if (toggleIfSame && state.selectedId === serviceId) {
      state.selectedId = null;
    } else {
      state.selectedId = serviceId;
    }
    if (state.selectedId) {
      state.userAdjustedCamera = true;
      ensureServiceVisible(state.selectedId);
    }
    updateGraphFocusClasses();
    renderDossier();
    updateInventorySelectionClasses();
  }

  function syncSegmentedButtons(container, attrName, activeVal) {
    var buttons = container.querySelectorAll('button[' + attrName + ']');
    for (var i = 0; i < buttons.length; i++) {
      var btn = buttons[i];
      var isMatch = btn.getAttribute(attrName) === activeVal;
      btn.classList.toggle('is-active', isMatch);
      btn.setAttribute('aria-pressed', isMatch ? 'true' : 'false');
    }
  }

  function clearAllFilters() {
    state.searchQuery = '';
    state.statusFilter = 'all';
    state.providerFilter = 'all';
    dom.searchInput.value = '';
    dom.btnClearSearch.hidden = true;
    syncSegmentedButtons(dom.statusFilterGroup, 'data-status', 'all');
    syncSegmentedButtons(dom.providerFilterGroup, 'data-provider', 'all');
    updateGraphFocusClasses();
    renderInventory();
  }

  /* ---------- Data Fetching & Auto Refresh ---------- */

  function scheduleNextRefresh() {
    if (state.refreshTimer) {
      clearTimeout(state.refreshTimer);
    }
    state.refreshTimer = setTimeout(function () {
      fetchMapData(false);
    }, REFRESH_MS);
  }

  async function fetchMapData(isManual) {
    if (state.isFetching) return;
    if (isManual && state.refreshTimer) {
      clearTimeout(state.refreshTimer);
      state.refreshTimer = null;
    }

    state.isFetching = true;
    state.lastFetchAt = Date.now();
    dom.btnRefresh.disabled = true;
    dom.btnRefresh.setAttribute('aria-busy', 'true');
    dom.refreshText.textContent = '刷新中…';
    renderHeaderAndBanners();

    var controller = typeof AbortController === 'function' ? new AbortController() : null;
    var timeoutId = controller
      ? setTimeout(function () { controller.abort(); }, FETCH_TIMEOUT_MS)
      : null;

    try {
      var fetchOpts = {
        method: 'GET',
        headers: { 'Accept': 'application/json' },
        cache: 'no-store'
      };
      if (controller) fetchOpts.signal = controller.signal;

      var resp = await fetch(API_ENDPOINT, fetchOpts);
      if (!resp.ok) {
        throw new Error('接口响应错误 (HTTP ' + resp.status + ')');
      }

      var json;
      try {
        json = await resp.json();
      } catch (_parseErr) {
        throw new Error('接口返回内容不是合法的 JSON');
      }

      var parsed = normalizeMapPayload(json);
      var structureChanged = parsed.topologySig !== state.topologySig;

      state.hasLoaded = true;
      state.errorMsg = '';
      state.lastSuccessAt = new Date();
      state.demo = parsed.demo;
      state.generatedAt = parsed.generatedAt;
      state.services = parsed.services;
      state.serviceMap = parsed.serviceMap;
      state.edges = parsed.edges;
      state.topologySig = parsed.topologySig;

      if (state.selectedId && !state.serviceMap.has(state.selectedId)) {
        state.selectedId = null;
      }

      state.layout = computeGraphLayout(state.services, state.edges);
      if (structureChanged) {
        state.needsDefaultCamera = true;
      }

      renderAll();
    } catch (err) {
      var reason = (err && err.name === 'AbortError')
        ? '请求超时，请检查后端服务是否可达'
        : ((err && err.message) ? cleanStr(err.message, 180) : '网络请求失败');

      if (state.hasLoaded && state.lastSuccessAt) {
        state.errorMsg = reason + '（当前保留 ' + formatClock(state.lastSuccessAt) + ' 成功同步的数据与选中状态）';
      } else {
        state.errorMsg = reason;
      }
      renderHeaderAndBanners();
      if (!state.hasLoaded) {
        renderGraph();
        renderDossier();
        renderInventory();
      }
    } finally {
      if (timeoutId) clearTimeout(timeoutId);
      state.isFetching = false;
      dom.btnRefresh.disabled = false;
      dom.btnRefresh.setAttribute('aria-busy', 'false');
      dom.refreshText.textContent = '刷新';
      renderHeaderAndBanners();
      scheduleNextRefresh();
    }
  }

  /* ---------- Event Binding ---------- */

  function bindEvents() {
    dom.btnRefresh.addEventListener('click', function () {
      fetchMapData(true);
    });

    dom.btnRetry.addEventListener('click', function () {
      fetchMapData(true);
    });

    dom.btnClearFocus.addEventListener('click', function () {
      selectService(null, false);
    });

    dom.btnDossierClose.addEventListener('click', function () {
      selectService(null, false);
    });

    dom.btnZoomIn.addEventListener('click', function () {
      stepZoom(1.22);
    });

    dom.btnZoomOut.addEventListener('click', function () {
      stepZoom(1 / 1.22);
    });

    dom.btnZoomReset.addEventListener('click', function () {
      resetCamera();
    });

    // SVG Node Click & Keyboard Activation
    var drag = {
      active: false,
      moved: false,
      suppressNextClick: false,
      pointerId: null,
      startX: 0,
      startY: 0,
      basePanX: 0,
      basePanY: 0
    };

    dom.graphNodes.addEventListener('click', function (ev) {
      if (drag.suppressNextClick) {
        drag.suppressNextClick = false;
        ev.stopPropagation();
        return;
      }
      var nodeEl = ev.target.closest('.graph-node');
      if (!nodeEl) return;
      ev.stopPropagation();
      selectService(nodeEl.dataset.serviceId, true);
    });

    dom.graphNodes.addEventListener('keydown', function (ev) {
      if (ev.key !== 'Enter' && ev.key !== ' ') return;
      var nodeEl = ev.target.closest('.graph-node');
      if (!nodeEl) return;
      ev.preventDefault();
      selectService(nodeEl.dataset.serviceId, true);
    });

    // SVG Canvas Pan & Background Click-to-Clear
    dom.svg.addEventListener('pointerdown', function (ev) {
      if (ev.button !== 0 && ev.pointerType === 'mouse') return;
      var isPannedOrZoomed = state.camera.zoom > 1.02 || Math.abs(state.camera.panX) > 2 || Math.abs(state.camera.panY) > 2;
      if (ev.pointerType === 'touch' && !isPannedOrZoomed) return;
      if (ev.pointerType === 'mouse' && ev.target.closest('.graph-node') && !isPannedOrZoomed) return;

      drag.active = true;
      drag.moved = false;
      drag.pointerId = ev.pointerId;
      drag.startX = ev.clientX;
      drag.startY = ev.clientY;
      drag.basePanX = state.camera.panX;
      drag.basePanY = state.camera.panY;
    });

    dom.svg.addEventListener('pointermove', function (ev) {
      if (!drag.active || ev.pointerId !== drag.pointerId || !state.layout) return;
      var dx = ev.clientX - drag.startX;
      var dy = ev.clientY - drag.startY;
      if (!drag.moved && Math.hypot(dx, dy) > 6) {
        drag.moved = true;
        state.userAdjustedCamera = true;
        dom.graphViewport.classList.add('is-dragging');
        if (dom.svg.setPointerCapture) {
          try { dom.svg.setPointerCapture(ev.pointerId); } catch (_e) { /* noop */ }
        }
      }
      if (!drag.moved) return;

      var rect = dom.svg.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      var b = state.layout.bounds;
      var vw = b.w / state.camera.zoom;
      var vh = b.h / state.camera.zoom;
      var scale = Math.max(vw / rect.width, vh / rect.height);

      state.camera.panX = drag.basePanX - dx * scale;
      state.camera.panY = drag.basePanY - dy * scale;
      applyCamera();
    });

    function finishDrag(ev) {
      if (!drag.active || (ev && ev.pointerId !== drag.pointerId)) return;
      drag.suppressNextClick = drag.moved;
      drag.active = false;
      drag.moved = false;
      dom.graphViewport.classList.remove('is-dragging');
    }

    dom.svg.addEventListener('pointerup', finishDrag);
    dom.svg.addEventListener('pointercancel', finishDrag);

    dom.svg.addEventListener('click', function (ev) {
      if (drag.suppressNextClick) {
        drag.suppressNextClick = false;
        return;
      }
      if (!ev.target.closest('.graph-node') && state.selectedId) {
        selectService(null, false);
      }
    });

    dom.graphViewport.addEventListener('wheel', function (ev) {
      if (!ev.ctrlKey && !ev.metaKey) return;
      ev.preventDefault();
      stepZoom(ev.deltaY < 0 ? 1.12 : 1 / 1.12);
    }, { passive: false });

    // Dossier Upstream / Downstream Jump
    dom.dossierContent.addEventListener('click', function (ev) {
      var btn = ev.target.closest('.rel-btn');
      if (!btn || !btn.dataset.targetId) return;
      selectService(btn.dataset.targetId, false);
    });

    // Inventory Search & Segmented Filters
    dom.searchInput.addEventListener('input', function () {
      state.searchQuery = dom.searchInput.value.trim();
      dom.btnClearSearch.hidden = !dom.searchInput.value;
      updateGraphFocusClasses();
      renderInventory();
    });

    dom.btnClearSearch.addEventListener('click', function () {
      dom.searchInput.value = '';
      state.searchQuery = '';
      dom.btnClearSearch.hidden = true;
      dom.searchInput.focus();
      updateGraphFocusClasses();
      renderInventory();
    });

    dom.statusFilterGroup.addEventListener('click', function (ev) {
      var btn = ev.target.closest('button[data-status]');
      if (!btn) return;
      var val = btn.getAttribute('data-status') || 'all';
      state.statusFilter = val;
      syncSegmentedButtons(dom.statusFilterGroup, 'data-status', val);
      updateGraphFocusClasses();
      renderInventory();
    });

    dom.providerFilterGroup.addEventListener('click', function (ev) {
      var btn = ev.target.closest('button[data-provider]');
      if (!btn) return;
      var val = btn.getAttribute('data-provider') || 'all';
      state.providerFilter = val;
      syncSegmentedButtons(dom.providerFilterGroup, 'data-provider', val);
      updateGraphFocusClasses();
      renderInventory();
    });

    // Inventory Row Click & Keyboard Activation
    dom.serviceTbody.addEventListener('click', function (ev) {
      var row = ev.target.closest('.service-row');
      if (!row) return;
      selectService(row.dataset.serviceId, true);
    });

    dom.serviceTbody.addEventListener('keydown', function (ev) {
      var row = ev.target.closest('.service-row');
      if (!row) return;
      if (ev.key === 'Enter' || ev.key === ' ') {
        ev.preventDefault();
        selectService(row.dataset.serviceId, true);
      } else if (ev.key === 'ArrowDown' && row.nextElementSibling) {
        ev.preventDefault();
        row.nextElementSibling.focus();
      } else if (ev.key === 'ArrowUp' && row.previousElementSibling) {
        ev.preventDefault();
        row.previousElementSibling.focus();
      }
    });

    // Global Escape to Clear Selection
    document.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape') {
        if (document.activeElement === dom.searchInput && dom.searchInput.value) {
          dom.searchInput.value = '';
          state.searchQuery = '';
          dom.btnClearSearch.hidden = true;
          updateGraphFocusClasses();
          renderInventory();
          return;
        }
        if (state.selectedId) {
          selectService(null, false);
        }
      }
    });

    // Resume Auto Refresh promptly on tab visibility restore
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible' && Date.now() - state.lastFetchAt >= REFRESH_MS) {
        fetchMapData(false);
      }
    });

    window.addEventListener('resize', function () {
      if (!state.hasLoaded || !state.layout) return;
      var narrowNow = isNarrowViewport();
      if (narrowNow !== state.lastNarrowMode) {
        state.lastNarrowMode = narrowNow;
        if (!state.userAdjustedCamera) {
          applyDefaultCamera();
        } else if (narrowNow && state.selectedId) {
          ensureServiceVisible(state.selectedId);
        }
      }
    });
  }

  function init() {
    cacheDom();
    bindEvents();
    fetchMapData(false);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
