const CORE_COUNT = 4;
const LINE_COUNT = 8;

const coreSelect = document.getElementById("coreSelect");
const lineSelect = document.getElementById("lineSelect");
const actionSelect = document.getElementById("actionSelect");
const runOpBtn = document.getElementById("runOpBtn");
const randomOpBtn = document.getElementById("randomOpBtn");
const resetBtn = document.getElementById("resetBtn");

const stateTable = document.getElementById("stateTable");
const busReadStat = document.getElementById("busReadStat");
const busReadXStat = document.getElementById("busReadXStat");
const invalidateStat = document.getElementById("invalidateStat");
const opStat = document.getElementById("opStat");
const lastOpView = document.getElementById("lastOpView");
const traceList = document.getElementById("traceList");

const state = {
  lines: [],
  metrics: {
    busRead: 0,
    busReadX: 0,
    invalidations: 0,
    totalOps: 0
  },
  trace: []
};

function initSelectors() {
  coreSelect.innerHTML = "";
  for (let i = 0; i < CORE_COUNT; i += 1) {
    const opt = document.createElement("option");
    opt.value = String(i);
    opt.textContent = `core-${i}`;
    coreSelect.appendChild(opt);
  }

  lineSelect.innerHTML = "";
  for (let i = 0; i < LINE_COUNT; i += 1) {
    const opt = document.createElement("option");
    opt.value = String(i);
    opt.textContent = `line-${i}`;
    lineSelect.appendChild(opt);
  }
}

function resetState() {
  state.lines = Array.from({ length: CORE_COUNT }, () => Array(LINE_COUNT).fill("I"));
  state.metrics = {
    busRead: 0,
    busReadX: 0,
    invalidations: 0,
    totalOps: 0
  };
  state.trace = [];
  lastOpView.textContent = "No operation executed yet.";
}

function ownersForLine(line) {
  const owners = [];
  for (let c = 0; c < CORE_COUNT; c += 1) {
    if (state.lines[c][line] !== "I") {
      owners.push(c);
    }
  }
  return owners;
}

function invalidateOthers(core, line) {
  let count = 0;
  for (let c = 0; c < CORE_COUNT; c += 1) {
    if (c === core) continue;
    if (state.lines[c][line] !== "I") {
      state.lines[c][line] = "I";
      count += 1;
    }
  }
  state.metrics.invalidations += count;
  return count;
}

function recordTrace(text) {
  state.trace.unshift(text);
  state.trace = state.trace.slice(0, 26);
}

function runRead(core, line) {
  const local = state.lines[core][line];

  if (local === "M" || local === "E" || local === "S") {
    return {
      event: "cache_hit",
      detail: `core-${core} READ line-${line} hit in ${local}`
    };
  }

  const owners = ownersForLine(line).filter((o) => o !== core);
  state.metrics.busRead += 1;

  if (!owners.length) {
    state.lines[core][line] = "E";
    return {
      event: "bus_read",
      detail: `core-${core} READ line-${line} fetched from memory -> E`
    };
  }

  owners.forEach((owner) => {
    if (state.lines[owner][line] === "M" || state.lines[owner][line] === "E") {
      state.lines[owner][line] = "S";
    }
  });
  state.lines[core][line] = "S";

  return {
    event: "bus_read_shared",
    detail: `core-${core} READ line-${line} shared with cores [${owners.join(", ")}]`
  };
}

function runWrite(core, line) {
  const local = state.lines[core][line];

  if (local === "M") {
    return {
      event: "cache_hit",
      detail: `core-${core} WRITE line-${line} hit in M`
    };
  }

  if (local === "E") {
    state.lines[core][line] = "M";
    return {
      event: "silent_upgrade",
      detail: `core-${core} WRITE line-${line} E->M (silent)`
    };
  }

  if (local === "S") {
    const inv = invalidateOthers(core, line);
    state.lines[core][line] = "M";
    state.metrics.busReadX += 1;
    return {
      event: "upgrade",
      detail: `core-${core} WRITE line-${line} S->M, invalidated ${inv}`
    };
  }

  // local I
  const owners = ownersForLine(line).filter((o) => o !== core);
  const inv = invalidateOthers(core, line);
  state.metrics.busReadX += 1;
  state.lines[core][line] = "M";

  if (!owners.length) {
    return {
      event: "bus_readx",
      detail: `core-${core} WRITE line-${line} fetched exclusive -> M`
    };
  }

  return {
    event: "bus_readx_invalidate",
    detail: `core-${core} WRITE line-${line} invalidated owners [${owners.join(", ")}], count ${inv}`
  };
}

function executeOperation(core, line, action) {
  let result;
  if (action === "READ") {
    result = runRead(core, line);
  } else {
    result = runWrite(core, line);
  }

  state.metrics.totalOps += 1;

  const opSummary = `op#${state.metrics.totalOps} ${action} core-${core} line-${line} -> ${result.event}`;
  lastOpView.textContent = `${opSummary}\n${result.detail}`;
  recordTrace(`${opSummary} | ${result.detail}`);

  render();
}

function randomOperation() {
  const core = Math.floor(Math.random() * CORE_COUNT);
  const line = Math.floor(Math.random() * LINE_COUNT);
  const action = Math.random() < 0.5 ? "READ" : "WRITE";

  coreSelect.value = String(core);
  lineSelect.value = String(line);
  actionSelect.value = action;

  executeOperation(core, line, action);
}

function renderTable() {
  stateTable.innerHTML = "";

  const head = document.createElement("tr");
  const first = document.createElement("th");
  first.textContent = "Core\\Line";
  head.appendChild(first);

  for (let l = 0; l < LINE_COUNT; l += 1) {
    const th = document.createElement("th");
    th.textContent = `L${l}`;
    head.appendChild(th);
  }
  stateTable.appendChild(head);

  for (let c = 0; c < CORE_COUNT; c += 1) {
    const tr = document.createElement("tr");
    const th = document.createElement("th");
    th.textContent = `Core-${c}`;
    tr.appendChild(th);

    for (let l = 0; l < LINE_COUNT; l += 1) {
      const td = document.createElement("td");
      const s = state.lines[c][l];
      td.textContent = s;
      td.dataset.state = s;
      tr.appendChild(td);
    }

    stateTable.appendChild(tr);
  }
}

function renderMetrics() {
  busReadStat.textContent = String(state.metrics.busRead);
  busReadXStat.textContent = String(state.metrics.busReadX);
  invalidateStat.textContent = String(state.metrics.invalidations);
  opStat.textContent = String(state.metrics.totalOps);
}

function renderTrace() {
  traceList.innerHTML = "";
  if (!state.trace.length) {
    const li = document.createElement("li");
    li.textContent = "No bus activity yet.";
    traceList.appendChild(li);
    return;
  }

  state.trace.forEach((event) => {
    const li = document.createElement("li");
    li.textContent = event;
    traceList.appendChild(li);
  });
}

function render() {
  renderTable();
  renderMetrics();
  renderTrace();
}

runOpBtn.addEventListener("click", () => {
  const core = Number(coreSelect.value);
  const line = Number(lineSelect.value);
  const action = actionSelect.value;
  executeOperation(core, line, action);
});

randomOpBtn.addEventListener("click", randomOperation);

resetBtn.addEventListener("click", () => {
  resetState();
  render();
});

initSelectors();
resetState();
render();
