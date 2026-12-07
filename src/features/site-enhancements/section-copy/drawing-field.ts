const DRAWING_NAME = "UF_CHERTEZH";

export function getDrawingField(form: HTMLFormElement) {
  const fields = Array.from(form.querySelectorAll<HTMLInputElement>(`input[name="${DRAWING_NAME}"]`));
  const previous = form.querySelector<HTMLInputElement>(`input[name="${DRAWING_NAME}_old_id"]`);
  const filled = Number(previous?.value) > 0 || fields.some((field) =>
    !field.classList.contains("adm-input-file-none") &&
    (field.type === "file" ? Boolean(field.files?.length) : Boolean(field.value.trim())),
  );
  const widget = form.querySelector("#bx_file_uf_chertezh_cont");
  const input = widget
    ? widget.querySelector<HTMLInputElement>('.adm-input-file input[type="file"].adm-designed-file')
    : fields.find((field) => field.type === "file");

  return { filled, input: input && !input.matches(":disabled") ? input : null };
}

export function attachDrawingFile(form: HTMLFormElement, input: HTMLInputElement, file: File): boolean {
  const widget = input.closest(".adm-input-file-control");
  const transfer = new DataTransfer();
  transfer.items.add(file);
  input.files = transfer.files;
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));

  // Bitrix moves and names the visible picker during change, and sets its filename label.
  const label = input.closest(".adm-input-file")?.querySelector("span");
  const accepted = input.form === form && input.name === DRAWING_NAME && !input.matches(":disabled") &&
    input.files?.[0]?.name === file.name && (!widget || label?.textContent?.trim() === file.name);
  if (!accepted) input.value = "";
  return accepted;
}
