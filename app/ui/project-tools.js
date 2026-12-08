function bindProjectTools({ $, gym, el, task, modal, closeModal, message }) {
  const kinds = {
    server: "로컬 서버",
    browser: "테스트 브라우저",
    emulator: "에뮬레이터",
    window: "앱 창",
  };
  function button(text, action) {
    const b = el("button", text, "textButton");
    b.onclick = action;
    return b;
  }
  function row(label, detail, checked, toggle) {
    const line = el("label", undefined, "fileRow"),
      box = el("input"),
      name = el("span", label);
    box.type = "checkbox";
    box.checked = checked;
    box.onchange = () => toggle(box.checked);
    name.append(el("small", detail));
    line.append(box, name);
    return line;
  }
  function change(set, key, checked) {
    if (checked) set.add(key);
    else set.delete(key);
  }
  function collection() {
    return task("작업 세트를 불러오고 있습니다.", async () => {
      const sets = await gym.worksets(),
        list = el("div", undefined, "fileList");
      for (const s of sets) {
        const line = el("div", undefined, "fileRow"),
          name = el("span", s.name);
        name.append(el("small", "등록 항목 " + s.items.length + "개"));
        line.append(
          name,
          button("편집", () => edit(s)),
          button("실행 항목 보기", () => preview(s)),
        );
        list.append(line);
      }
      if (!sets.length)
        list.append(
          el("p", "프로젝트를 만든 뒤 함께 닫을 앱과 서버를 등록하세요."),
        );
      modal(
        "개발 종료 작업 세트",
        [list],
        [["프로젝트 추가", () => edit(null)]],
      );
    });
  }
  function edit(set) {
    task("등록할 수 있는 앱과 서버를 찾고 있습니다.", async () => {
      const live = await gym["dev-list"](),
        saved = set?.items || [];
      const options = new Map(saved.map((a) => [a.key, a]));
      for (const a of live.rows) options.set(a.key, a);
      const chosen = new Set(saved.map((a) => a.key)),
        list = el("div", undefined, "fileList");
      const name = el("input");
      name.value = set?.name || "";
      name.maxLength = 80;
      name.placeholder = "예: 포털 개발";
      name.setAttribute("aria-label", "프로젝트 이름");
      const field = el("label", "프로젝트 이름", "projectName");
      field.append(name);
      const hint = el(
        "p",
        "전용 프로필 브라우저, 에뮬레이터, TCP 수신 중인 개발 서버를 찾습니다. ‘이번 실행만’ 항목은 재시작 후 다시 등록하세요.",
        "subtle",
      );
      const warning = el("p", "", "subtle");
      for (const a of options.values()) {
        const detail = [
          kinds[a.kind],
          a.hint,
          a.pid ? "PID " + a.pid : "현재 미실행",
          a.sessionOnly ? "이번 실행만" : "",
        ]
          .filter(Boolean)
          .join(" · ");
        list.append(
          row(a.name, detail, chosen.has(a.key), (v) =>
            change(chosen, a.key, v),
          ),
        );
      }
      if (!options.size)
        list.append(
          el(
            "p",
            "등록할 항목이 없습니다. 대상 앱이나 서버를 실행한 뒤 다시 열어 주세요.",
          ),
        );
      const actions = [["목록", collection, "secondary"]];
      if (set)
        actions.push([
          "프로젝트 삭제",
          () =>
            modal(
              "작업 세트를 삭제할까요?",
              [
                el(
                  "p",
                  set.name +
                    "의 등록 목록을 삭제합니다. 실행 중인 앱은 계속 실행됩니다.",
                ),
              ],
              [
                ["취소", () => edit(set), "secondary"],
                [
                  "삭제",
                  async () => {
                    let ok = false;
                    await task("삭제 중", async () => {
                      await gym["workset-delete"](set.id);
                      ok = true;
                    });
                    if (ok) collection();
                  },
                ],
              ],
            ),
          "secondary",
        ]);
      actions.push([
        "저장",
        async () => {
          if (!name.value.trim() || !chosen.size) {
            warning.textContent =
              "프로젝트 이름을 입력하고 항목을 하나 이상 선택하세요.";
            return;
          }
          let ok = false;
          await task("작업 세트를 저장하고 있습니다.", async () => {
            await gym["workset-save"](
              set?.id || null,
              name.value,
              [...chosen],
              live.id,
            );
            ok = true;
          });
          if (ok) collection();
        },
      ]);
      modal(
        set ? "작업 세트 편집" : "새 프로젝트",
        [field, hint, list, warning],
        actions,
      );
    });
  }
  function preview(set) {
    task("현재 실행 중인 등록 항목을 확인하고 있습니다.", async () => {
      const live = await gym["dev-list"](),
        keys = new Set(set.items.map((a) => a.key));
      const matches = live.rows.filter((a) => keys.has(a.key));
      const list = el("div", undefined, "fileList"),
        chosen = new Set(),
        warning = el("p", "", "subtle");
      for (const a of matches) {
        const id = a.pid + "/" + a.born;
        list.append(
          row(
            a.name,
            [kinds[a.kind], a.hint, "PID " + a.pid].join(" · "),
            false,
            (v) => change(chosen, id, v),
          ),
        );
      }
      const nodes = [
        el(
          "p",
          "실행 중인 등록 항목 " +
            matches.length +
            "개. 닫을 항목을 선택하세요.",
        ),
        list,
      ];
      let force = false;
      if (matches.some((a) => a.kind === "server"))
        nodes.push(
          row(
            "공유 터미널·창 없는 서버의 프로세스 종료 허용",
            "선택 시 Ctrl+C를 개별 전달할 수 없는 서버를 즉시 종료합니다. 진행 중인 요청이 중단될 수 있습니다.",
            false,
            (v) => (force = v),
          ),
        );
      nodes.push(warning);
      const actions = [["목록", collection, "secondary"]];
      if (matches.length)
        actions.push([
          "선택 항목 종료",
          () => {
            if (!chosen.size) {
              warning.textContent = "종료할 항목을 먼저 선택하세요.";
              return;
            }
            task("선택 항목을 다시 확인하고 있습니다.", async () => {
              const res = await gym["workset-close"](
                set.id,
                live.id,
                [...chosen],
                force,
              );
              const text = {
                closed: "종료 확인",
                pending: "종료 요청 전달",
                shared: "전용 콘솔 없음 · 실행 유지",
                skipped: "대상이 변경되었거나 접근할 수 없어 건너뜀",
              };
              message(
                "개발 종료 결과",
                ...res.map(
                  (a) => a.name + " (PID " + a.pid + ") · " + text[a.status],
                ),
              );
            });
          },
        ]);
      modal(set.name + " · 개발 종료", nodes, actions);
    });
  }
  $("setsTool").onclick = collection;
  $("startupTool").onclick = () =>
    task("시작 앱을 조회하고 있습니다.", async () => {
      let listing = await gym.startup();
      const list = el("div", undefined, "fileList"),
        search = el("input");
      search.placeholder = "앱 이름 또는 등록 위치 검색";
      search.setAttribute("aria-label", "시작 앱 검색");
      search.className = "searchInput";
      const count = el("p", undefined, "subtle");
      const feedback = el("p", "", "subtle");
      feedback.setAttribute("role", "status");
      const skipped = el("p", "", "subtle");
      function toggle(item) {
        task("자동 시작 설정을 변경하고 있습니다.", async () => {
          for (const b of list.querySelectorAll("button")) b.disabled = true;
          feedback.textContent = item.name + " 설정을 변경하고 있습니다.";
          try {
            listing = await gym["startup-change"](item.id, !item.enabled);
            feedback.textContent = listing.cancelled
              ? "권한 요청을 취소했습니다."
              : item.name +
                " 자동 시작을 " +
                (item.enabled ? "껐습니다." : "켰습니다.") +
                " 다음 로그인부터 적용됩니다.";
          } catch (error) {
            listing = await gym.startup();
            feedback.textContent = String(error.message || error).replace(
              /^Error invoking remote method '[^']+': Error: /,
              "",
            );
          } finally {
            draw();
          }
        });
      }
      function draw() {
        const { items } = listing;
        list.replaceChildren();
        const q = search.value.trim().toLowerCase();
        const found = items.filter((a) =>
          [a.name, a.source, a.scope, a.state].some((s) =>
            s.toLowerCase().includes(q),
          ),
        );
        count.textContent =
          "조회 " + items.length + "개 · 표시 " + found.length + "개";
        for (const a of found) {
          const line = el("div", undefined, "fileRow"),
            name = el("span", a.name);
          name.append(el("small", a.scope + " · " + a.source));
          line.append(name, el("b", a.state));
          if (a.canChange) {
            const action = a.enabled ? "끄기" : "켜기";
            const control = button(action, () => toggle(a));
            control.setAttribute("aria-label", a.name + " 자동 시작 " + action);
            if (a.machine)
              control.title =
                "모든 사용자에게 적용되며 관리자 권한이 필요합니다.";
            line.append(control);
          }
          list.append(line);
        }
        if (!found.length) list.append(el("p", "표시할 항목이 없습니다."));
        skipped.hidden = listing.skipped.length === 0;
        skipped.textContent = skipped.hidden
          ? ""
          : "조회하지 못한 위치: " + listing.skipped.join(", ");
      }
      search.oninput = draw;
      draw();
      const nodes = [
        el(
          "p",
          "PC를 켜고 Windows에 로그인하면 자동으로 시작되는 항목입니다. 끄면 다음 로그인부터 적용되며, 나중에 다시 켤 수 있습니다.",
        ),
        search,
        count,
        list,
        feedback,
        el(
          "p",
          "‘모든 사용자’ 항목을 변경하려면 관리자 권한이 필요합니다. ‘한 번 실행’ 항목은 다음 로그인에 실행되도록 등록된 일회성 작업입니다.",
          "subtle",
        ),
        skipped,
      ];
      modal("시작 앱 점검", nodes, [["닫기", closeModal]]);
    });
}
