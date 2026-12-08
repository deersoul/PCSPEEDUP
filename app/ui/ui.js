(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const gym = window.gym;
  let page = "home",
    result,
    sort = "memory",
    working = false,
    focusUntil = 0,
    focusNames = [];
  const percent = (n) =>
    Number.isFinite(n) ? Math.round(n) + "%" : "측정 불가";
  function bytes(n) {
    if (!Number.isFinite(n)) return "측정 불가";
    const powers = ["B", "KB", "MB", "GB", "TB"];
    const i = Math.min(
      4,
      Math.floor(Math.log(Math.max(n, 1)) / Math.log(1024)),
    );
    return (
      (n / 1024 ** i).toLocaleString("ko-KR", {
        maximumFractionDigits: i ? 1 : 0,
      }) +
      " " +
      powers[i]
    );
  }
  function el(tag, value, cls) {
    const node = document.createElement(tag);
    if (value !== undefined) node.textContent = value;
    if (cls) node.className = cls;
    return node;
  }
  function status(message) {
    $("status").textContent = message;
    $("status").hidden = !message;
  }
  function navigate(to) {
    page = to;
    $("pageTitle").textContent = {
      home: "성능 대시보드",
      report: "진단 결과",
      tools: "정리 도구",
    }[to];
    for (const id of ["hero", "metricsSection"]) $(id).hidden = to !== "home";
    $("reportSection").hidden = to !== "report";
    $("toolsSection").hidden = to === "report";
    document.querySelectorAll("[data-page]").forEach((b) => {
      b.classList.toggle("active", b.dataset.page === to);
      if (b.dataset.page === to) b.setAttribute("aria-current", "page");
      else b.removeAttribute("aria-current");
    });
    window.scrollTo(0, 0);
  }
  document
    .querySelectorAll("[data-page]")
    .forEach((b) => (b.onclick = () => navigate(b.dataset.page)));
  function lock(value) {
    working = value;
    for (const b of document.querySelectorAll(
      "#toolsSection button,#hero button,#measureAgain,#actions button,#dismiss",
    ))
      b.disabled = value;
  }
  function modal(title, nodes, buttons = []) {
    $("modalTitle").textContent = title;
    $("modalBody").replaceChildren(...nodes);
    $("actions").replaceChildren();
    for (const [caption, action, style] of buttons) {
      const b = el("button", caption, style || "primary");
      b.onclick = action;
      $("actions").append(b);
    }
    if (!$("modal").open) $("modal").showModal();
  }
  function closeModal() {
    $("modal").close();
  }
  $("dismiss").onclick = closeModal;
  $("modal").addEventListener("cancel", (e) => {
    if (working) e.preventDefault();
  });
  function message(title, ...lines) {
    modal(
      title,
      lines.map((s) => el("p", s)),
      [["확인", closeModal]],
    );
  }
  async function task(label, fn) {
    if (working) return;
    lock(true);
    status(label);
    try {
      await fn();
      status("");
    } catch (e) {
      const detail = String(e.message || e).replace(
        /^Error invoking remote method '[^']+': Error: /,
        "",
      );
      message("작업을 완료하지 못했어요", detail);
      status("다시 시도할 수 있습니다.");
    } finally {
      lock(false);
    }
  }
  function gauge(n) {
    const c = $("gauge").getContext("2d");
    c.clearRect(0, 0, 540, 312);
    for (let i = 0; i < 54; i++) {
      const angle = Math.PI + (i / 53) * Math.PI;
      const outer = i % 5 === 0 ? 239 : 232;
      c.strokeStyle =
        Number.isFinite(n) && i < Math.round((n * 54) / 100)
          ? "#c7f56b"
          : "#516b56";
      c.lineWidth = 6;
      c.beginPath();
      c.moveTo(270 + 197 * Math.cos(angle), 269 + 197 * Math.sin(angle));
      c.lineTo(270 + outer * Math.cos(angle), 269 + outer * Math.sin(angle));
      c.stroke();
    }
    $("dialValue").textContent = Number.isFinite(n) ? percent(n) : "—";
  }
  function display(sample) {
    const memory = 100 * (1 - sample.available / sample.total);
    for (const [key, n] of [
      ["cpu", sample.cpu],
      ["memory", memory],
      ["disk", sample.disk],
    ]) {
      $(key + "Value").textContent = percent(n);
      $(key + "Bar").value = n ?? 0;
    }
    $("memoryHint").textContent =
      bytes(sample.available) + " 사용 가능 / " + bytes(sample.total);
    gauge(memory);
    $("stamp").textContent =
      new Date().toLocaleTimeString("ko-KR", {
        hour: "2-digit",
        minute: "2-digit",
      }) + " 측정";
  }
  function ranked(key) {
    return result.apps
      .filter((a) => a[key] > 0)
      .sort((a, b) => b[key] - a[key]);
  }
  function appValue(a, key) {
    if (key === "cpu") return a.cpu.toFixed(1) + "%";
    return bytes(a[key]) + (key === "disk" ? "/s" : "");
  }
  function showReport() {
    const messages = {
      normal: "측정 중 뚜렷한 자원 부족은 없었어요",
      memory: "사용 가능한 메모리가 적어요",
      disk: "디스크가 오래 바쁘게 일했어요",
      cpu: "CPU 사용량이 높아요",
      partial: "일부 측정값을 읽지 못했어요",
    };
    $("verdict").textContent = messages[result.reason];
    const top = ranked(result.sort)[0];
    let detail =
      "가용 메모리 " +
      bytes(result.available) +
      " · 평균 CPU " +
      percent(result.cpu) +
      " · 평균 디스크 " +
      percent(result.disk) +
      ".";
    if (top && (result.sort !== "disk" || result.diskCounters)) {
      const metric = { memory: "메모리", cpu: "CPU", disk: "디스크 읽기·쓰기" }[
        result.sort
      ];
      detail +=
        " " +
        metric +
        " 사용량이 가장 큰 항목은 " +
        top.name +
        " (" +
        appValue(top, result.sort) +
        ")입니다.";
    }
    $("detail").textContent = detail;
    $("ranking").hidden = false;
    document.querySelectorAll("[data-sort]").forEach((b) => {
      b.classList.toggle("selected", b.dataset.sort === sort);
      b.setAttribute("aria-pressed", String(b.dataset.sort === sort));
    });
    const list = $("rankList");
    list.replaceChildren();
    if (sort === "disk" && !result.diskCounters) {
      list.append(el("li", "앱별 디스크 카운터를 읽을 수 없습니다."));
      return;
    }
    ranked(sort)
      .slice(0, 8)
      .forEach((a, i) => {
        const row = el("li", undefined, "rankRow");
        row.append(
          el("span", i + 1 + ". " + a.name),
          el("b", appValue(a, sort)),
        );
        list.append(row);
      });
    if (!list.children.length)
      list.append(el("li", "이 항목에서 기록된 앱 사용량이 없습니다."));
  }
  document.querySelectorAll("[data-sort]").forEach(
    (b) =>
      (b.onclick = () => {
        sort = b.dataset.sort;
        showReport();
      }),
  );
  gym.onSample((s) => {
    display(s);
    $("diagnose").textContent = s.i + " / 10초 측정 중";
    if (comparing) $("compareLabel").textContent = s.i + " / 10초 측정 중";
  });
  let baseline,
    following,
    comparing = false;
  function compareView() {
    $("comparePanel").hidden = !baseline;
    $("compareLabel").textContent = !baseline
      ? "정리 전후 10초 비교"
      : following
        ? "전후 비교 결과 보기"
        : "정리 후 10초 측정";
    if (!baseline) return;
    $("compareNext").hidden = !!following;
    $("compareTitle").textContent = following
      ? "정리 전후 비교 결과"
      : "정리 전 10초 측정 완료";
    $("compareInfo").textContent = following
      ? "두 측정 구간의 평균입니다. 같은 시간에 실행한 다른 작업도 수치에 영향을 줍니다."
      : "아래에서 필요한 정리를 마친 뒤 ‘정리 후 10초 측정’을 눌러 주세요.";
    const table = el("table");
    const head = table.createTHead().insertRow();
    for (const label of [
      "자원",
      "정리 전 · " + baseline.time,
      ...(following ? ["정리 후 · " + following.time, "변화"] : []),
    ])
      head.append(el("th", label));
    const body = table.createTBody();
    for (const [key, label] of [
      ["cpu", "CPU 사용률"],
      ["disk", "디스크 활성 시간"],
      ["available", "가용 메모리"],
    ]) {
      const row = body.insertRow(),
        format = key === "available" ? bytes : percent;
      row.insertCell().textContent = label;
      row.insertCell().textContent = format(baseline.values[key]);
      if (following) {
        row.insertCell().textContent = format(following.values[key]);
        const diff = following.values[key] - baseline.values[key];
        const change =
          key === "available"
            ? bytes(Math.abs(diff))
            : Math.abs(diff).toFixed(1) + "%p";
        row.insertCell().textContent =
          Number.isFinite(following.values[key]) &&
          Number.isFinite(baseline.values[key])
            ? (diff > 0 ? "+" : diff < 0 ? "−" : "") + change
            : "비교 불가";
      }
    }
    $("compareTable").replaceChildren(table);
  }
  function compareMeasure() {
    if (following) {
      $("comparePanel").scrollIntoView({ block: "center" });
      return;
    }
    task("비교용 10초 측정 중입니다.", async () => {
      comparing = true;
      try {
        const reading = await gym.diagnose();
        const segment = {
          values: reading.averages,
          time: new Date().toLocaleTimeString("ko-KR", { hour12: false }),
        };
        if (baseline) following = segment;
        else baseline = segment;
        display(reading);
        $("metricLabel").textContent =
          "CPU·디스크 10초 평균 / 메모리 마지막 측정값";
        navigate("tools");
      } finally {
        comparing = false;
        $("diagnose").textContent = "▶  10초 진단 시작";
        compareView();
      }
    });
  }
  $("compareTool").onclick = compareMeasure;
  $("compareNext").onclick = compareMeasure;
  $("compareReset").onclick = () => {
    baseline = null;
    following = null;
    compareView();
  };
  function measure() {
    task("CPU·메모리·디스크를 측정하고 있습니다.", async () => {
      navigate("home");
      $("metricLabel").textContent = "1초 간격 측정 중";
      $("diagnose").textContent = "측정 준비 중";
      try {
        result = await gym.diagnose();
        sort = result.sort;
        display(result);
        $("metricLabel").textContent =
          "CPU·디스크 10초 평균 / 메모리 마지막 측정값";
        showReport();
        navigate("report");
      } finally {
        $("diagnose").textContent = "▶  10초 진단 시작";
        if ($("metricLabel").textContent.includes("간격"))
          $("metricLabel").textContent = "마지막 측정값";
      }
    });
  }
  $("measureAgain").onclick = measure;
  $("diagnose").onclick = measure;
  $("ramTool").onclick = () =>
    task("대기 캐시를 확인하고 있습니다.", async () => {
      const info = await gym["ram-info"]();
      const nodes = [
        el("p", "낮은 우선순위 대기 캐시"),
        el("b", bytes(info.cache), "bigNumber"),
        el(
          "p",
          "Windows가 재사용할 수 있는 우선순위 0 캐시입니다. 이미 가용 메모리에 포함되어 있어 정리 후 가용량은 비슷할 수 있습니다.",
        ),
        el(
          "p",
          "현재 가용 메모리 " +
            bytes(info.available) +
            ". 정리를 실행하면 Windows가 관리자 권한을 요청할 수 있습니다.",
          "subtle",
        ),
      ];
      if (!info.cache) return modal("RAM 정리", nodes, [["확인", closeModal]]);
      modal("RAM 정리", nodes, [
        ["취소", closeModal, "secondary"],
        [
          "대기 캐시 정리",
          () =>
            task("대기 캐시를 정리하고 있습니다.", async () => {
              const r = await gym["ram-clean"]();
              const title = {
                done: "RAM 정리 완료",
                cancelled: "권한 요청을 취소했어요",
                empty: "정리할 대기 캐시가 없어요",
              }[r.status];
              message(
                title,
                "낮은 우선순위 대기 캐시  " +
                  bytes(r.before.cache) +
                  " → " +
                  bytes(r.after.cache),
                "사용 가능한 메모리  " +
                  bytes(r.before.available) +
                  " → " +
                  bytes(r.after.available),
              );
            }),
        ],
      ]);
    });
  function tempPreview(scan) {
    const selection = new Set();
    const size = el("b", bytes(scan.bytes), "bigNumber");
    const detail = el(
      "p",
      "7일 이상 지난 .tmp·.temp 중 Windows 임시 속성이 있는 파일입니다. 삭제할 항목을 선택하세요.",
    );
    const root = el("p", scan.root, "subtle");
    const list = el("div", undefined, "fileList"),
      selectAll = el("input");
    selectAll.type = "checkbox";
    const top = el("label", undefined, "fileRow");
    top.append(
      selectAll,
      el("span", "전체 " + scan.count.toLocaleString() + "개 선택"),
    );
    const footer = el("p", undefined, "subtle");
    let start = 0;
    function refresh() {
      selectAll.checked = selection.size === scan.count && scan.count > 0;
      selectAll.indeterminate =
        selection.size > 0 && selection.size < scan.count;
      footer.textContent =
        selection.size +
        "개 선택 · " +
        bytes([...selection].reduce((n, i) => n + scan.files[i].size, 0));
      if (scan.limited) footer.textContent += " · 한 번에 최대 20,000개 표시";
    }
    function draw() {
      list.replaceChildren();
      scan.files.slice(start, start + 40).forEach((f, j) => {
        const i = start + j,
          row = el("label", undefined, "fileRow"),
          box = el("input");
        box.type = "checkbox";
        box.checked = selection.has(i);
        box.onchange = () => {
          if (box.checked) selection.add(i);
          else selection.delete(i);
          refresh();
        };
        row.append(box, el("span", f.name), el("b", bytes(f.size)));
        list.append(row);
      });
      if (scan.count > 40) {
        for (const [label, delta] of [
          ["이전 40개", -40],
          ["다음 40개", 40],
        ]) {
          const b = el("button", label, "textButton");
          b.disabled = start + delta < 0 || start + delta >= scan.count;
          b.onclick = () => {
            start += delta;
            draw();
            list.scrollTop = 0;
          };
          list.append(b);
        }
      }
      refresh();
    }
    selectAll.onchange = () => {
      selection.clear();
      if (selectAll.checked) scan.files.forEach((_, i) => selection.add(i));
      draw();
    };
    draw();
    if (!scan.count)
      return message(
        "정리할 임시 파일이 없어요",
        "검사 위치  " + scan.root,
        "7일 이상 지난 .tmp·.temp 중 Windows 임시 속성이 있는 파일 0개. 접근 제한 또는 제외 항목 " +
          scan.skipped +
          "개.",
      );
    modal(
      "임시 파일 정리",
      [size, detail, root, top, list, footer],
      [
        ["취소", closeModal, "secondary"],
        [
          "선택 파일 삭제",
          () => {
            if (!selection.size) {
              footer.textContent = "삭제할 파일을 먼저 선택하세요.";
              return;
            }
            task("선택한 파일을 다시 확인하고 삭제합니다.", async () => {
              const r = await gym["temp-clean"](scan.id, [...selection]);
              message(
                "임시 파일 정리 결과",
                "삭제한 파일 " + r.removed + "개 · " + bytes(r.bytes),
                "사용 중이거나 변경되어 건너뛴 파일 " + r.skipped + "개",
              );
            });
          },
        ],
      ],
    );
  }
  $("tempTool").onclick = () =>
    task("사용자 Temp 폴더를 검사하고 있습니다.", async () =>
      tempPreview(await gym["temp-scan"]()),
    );
  $("appsTool").onclick = () =>
    task("열려 있는 앱을 확인하고 있습니다.", async () => {
      const apps = await gym["app-list"]();
      if (!apps.length)
        return message(
          "닫을 수 있는 앱이 없어요",
          "현재 세션에서 정상 종료를 요청할 수 있는 창이 없습니다.",
        );
      const list = el("div", undefined, "fileList"),
        keys = new Set(),
        note = el(
          "p",
          "닫을 창을 선택하세요. 저장 확인 창이 뜨면 해당 앱에서 계속 진행하세요.",
        );
      for (const a of apps) {
        const row = el("label", undefined, "fileRow"),
          name = el("span", a.name),
          box = el("input");
        box.type = "checkbox";
        name.append(el("small", a.title));
        const key = a.pid + "/" + a.born;
        box.onchange = () => {
          if (box.checked) keys.add(key);
          else keys.delete(key);
        };
        row.append(box, name, el("b", bytes(a.memory)));
        list.append(row);
      }
      modal(
        "사용하지 않는 앱 닫기",
        [note, list],
        [
          ["취소", closeModal, "secondary"],
          [
            "선택 앱 정상 종료",
            () => {
              if (!keys.size) {
                note.textContent = "종료할 앱을 먼저 선택하세요.";
                return;
              }
              task("선택한 앱의 종료 여부를 확인하고 있습니다.", async () => {
                const r = await gym["app-close"]([...keys]);
                const states = {
                  closed: "종료 확인",
                  pending: "종료 요청 전달 · 확인 대기",
                  skipped: "건너뜀",
                };
                message(
                  "앱 종료 결과",
                  "가용 메모리 " + bytes(r.before) + " → " + bytes(r.after),
                  ...r.statuses.map((s) => s.name + " · " + states[s.status]),
                );
              });
            },
          ],
        ],
      );
    });
  function focusLabel() {
    if (!focusUntil) {
      $("focusLabel").textContent = "10분 집중 모드";
      $("focusHint").textContent = "동기화 앱의 CPU 우선순위 조절";
      return;
    }
    const left = Math.max(0, Math.ceil((focusUntil - Date.now()) / 1000));
    $("focusLabel").textContent =
      "집중 모드 해제 · " +
      Math.floor(left / 60) +
      ":" +
      String(left % 60).padStart(2, "0");
    $("focusHint").textContent = focusNames.join(", ") + " 우선순위 낮춤";
  }
  gym.onFocusEnded((r) => {
    focusUntil = 0;
    focusLabel();
    if (r.failures.length)
      message(
        "복원 상태 확인 필요",
        "일부 프로세스의 CPU 우선순위를 복원할 수 없었습니다.",
      );
  });
  $("focusTool").onclick = () =>
    task("집중 모드 상태를 확인하고 있습니다.", async () => {
      if (focusUntil) {
        await gym["focus-stop"]();
        return;
      }
      const r = await gym["focus-start"]();
      if (!r.names.length)
        return message(
          "적용할 동기화 앱이 없어요",
          "백그라운드에서 보통 우선순위로 실행 중인 OneDrive, Dropbox 또는 Google Drive가 없습니다.",
        );
      focusNames = r.names;
      focusUntil = Date.now() + 600000;
      focusLabel();
      message(
        "10분 집중 모드 시작",
        r.names.join(", ") +
          "의 CPU 우선순위를 한 단계 낮췄습니다. 10분 후 또는 PC빨라GYM 종료 시 원래대로 복원합니다.",
      );
    });
  setInterval(() => {
    if (focusUntil) focusLabel();
  }, 1000);
  gauge(null);
  bindProjectTools({ $, gym, el, task, modal, closeModal, message });
  task("현재 PC 상태를 불러오고 있습니다.", async () => {
    const info = await gym.overview();
    $("host").textContent = info.host;
    display(info.sample);
  });
})();
