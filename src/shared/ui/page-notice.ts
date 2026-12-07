import "./page-notice.css";

type NoticeKind = "complete" | "warning" | "error";

export function createPageNotice(doc: Document) {
  const panel = doc.createElement("aside");
  panel.className = "cnc1-page-notice";
  panel.hidden = true;

  const status = doc.createElement("div");
  status.setAttribute("role", "status");
  status.setAttribute("aria-atomic", "true");
  const title = doc.createElement("strong");
  const messages = doc.createElement("div");
  messages.className = "cnc1-page-notice__messages";
  status.append(title, messages);

  const close = doc.createElement("button");
  close.type = "button";
  close.setAttribute("aria-label", "Закрыть уведомление");
  close.textContent = "×";
  const hide = () => { panel.hidden = true; };
  close.addEventListener("click", hide);
  panel.append(status, close);
  doc.body.append(panel);

  return {
    hide,
    show(kind: NoticeKind, heading: string, lines: string[]) {
      panel.dataset.kind = kind;
      panel.hidden = false;
      title.textContent = heading;
      messages.replaceChildren(...lines.map((line) => {
        const paragraph = doc.createElement("p");
        paragraph.textContent = line;
        return paragraph;
      }));
    },
    remove() {
      panel.remove();
    },
  };
}
