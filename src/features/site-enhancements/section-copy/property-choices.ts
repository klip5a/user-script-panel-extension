import type { SectionPropertyOption } from "./property-matching";
import "./property-choices.css";

const TRIGGER_CLASS = "cnc1-property-choice-trigger";

type RowChoice = {
  source: SectionPropertyOption;
  options: SectionPropertyOption[];
  isUsed: (code: string) => boolean;
  apply: (code: string) => void;
};

export function createSectionPropertyChoices(form: HTMLFormElement) {
  const doc = form.ownerDocument;
  const rows = new WeakMap<HTMLSelectElement, RowChoice>();
  const triggers = new WeakMap<HTMLSelectElement, HTMLButtonElement>();
  const owned = new WeakSet<Element>();
  let dialog: HTMLDialogElement | undefined;

  // Bitrix can clone a row together with its markup when adding a property.
  const observer = new MutationObserver(() => {
    form.querySelectorAll(`.${TRIGGER_CLASS}`).forEach((trigger) => {
      if (!owned.has(trigger)) trigger.remove();
    });
  });
  observer.observe(form, { childList: true, subtree: true });

  function openChoices(select: HTMLSelectElement, row: RowChoice) {
    dialog?.remove();
    const popup = doc.createElement("dialog");
    dialog = popup;
    popup.className = "cnc1-property-choice-dialog";
    popup.setAttribute("aria-label", "Похожие свойства");
    popup.addEventListener("close", () => popup.remove(), { once: true });

    const header = doc.createElement("header");
    const title = doc.createElement("strong");
    title.textContent = "Похожие свойства";
    const close = doc.createElement("button");
    close.type = "button";
    close.textContent = "×";
    close.setAttribute("aria-label", "Закрыть список свойств");
    close.addEventListener("click", () => popup.close());
    header.append(title, close);

    const description = doc.createElement("p");
    description.textContent = row.source.label;
    const list = doc.createElement("ul");
    for (const option of row.options) {
      const item = doc.createElement("li");
      const choice = doc.createElement("button");
      choice.type = "button";
      choice.textContent = option.label;
      const current = select.value === option.code;
      const used = row.isUsed(option.code);
      if (current || used) {
        const status = doc.createElement("small");
        status.textContent = current ? "Выбрано" : "Уже в другой строке";
        choice.append(status);
        choice.disabled = true;
      }
      choice.addEventListener("click", () => {
        if (!select.isConnected || select.disabled || row.isUsed(option.code) ||
          !Array.from(select.options).some((item) => item.value === option.code && !item.matches(":disabled"))) return;
        row.apply(option.code);
        popup.close();
      });
      item.append(choice);
      list.append(item);
    }
    popup.append(header, description, list);
    doc.body.append(popup);
    popup.showModal();
  }

  return {
    sourceCode(select: HTMLSelectElement) { return rows.get(select)?.source.code; },
    track(select: HTMLSelectElement, row: RowChoice) {
      rows.set(select, row);
      const current = triggers.get(select);
      if (row.options.length === 0 || (row.options.length === 1 && row.options[0].code === row.source.code)) {
        current?.remove();
        return;
      }
      const label = `Похожие свойства для ${row.source.label}`;
      if (current?.isConnected) {
        current.setAttribute("aria-label", label);
        return;
      }

      const trigger = doc.createElement("button");
      trigger.type = "button";
      trigger.className = TRIGGER_CLASS;
      trigger.textContent = "!";
      trigger.title = "Похожие свойства";
      trigger.setAttribute("aria-label", label);
      trigger.setAttribute("aria-haspopup", "dialog");
      trigger.addEventListener("click", () => {
        const latest = rows.get(select);
        if (latest) openChoices(select, latest);
      });
      owned.add(trigger);
      (select.closest(".select-helper-wrapper") ?? select).before(trigger);
      triggers.set(select, trigger);
    },
    remove() {
      observer.disconnect();
      dialog?.remove();
      form.querySelectorAll(`.${TRIGGER_CLASS}`).forEach((trigger) => trigger.remove());
    },
  };
}
