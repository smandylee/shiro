// 시로와 대화: her room (chat and narration tabs, the same conversation as in Discord) is step 3.
// Until then this screen says where to find her.

import { h, show } from "/ui.js";
import { token } from "/api.js";

export async function render(main, { reload }) {
  show(
    main,
    h(
      "section",
      { class: "card", "aria-labelledby": "c-title" },
      h("div", { class: "card-head" }, h("h2", { id: "c-title" }, "시로와 대화")),
      h("p", null, "대화방은 다음 단계에서 열려요. 그때까지는 디스코드에서 시로와 대화해 주세요. 디스코드에서 한 말과 이어지게 만들 거예요."),
      h("p", { class: "sub" }, "다른 기기를 쓰게 되면 이 기기의 토큰을 지울 수 있어요."),
      h(
        "button",
        {
          type: "button",
          class: "btn",
          onClick: () => {
            token.clear();
            reload();
          },
        },
        "이 기기에서 로그아웃"
      )
    )
  );
}
