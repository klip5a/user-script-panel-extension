export function getCoverField(form: HTMLFormElement) {
  const block = form.querySelector<HTMLElement>("#bx_file_picture_block");
  const input = block?.querySelector<HTMLInputElement>('#bx_file_picture_input[type="file"]');
  return {
    alreadySelected: Boolean(block?.querySelector(".adm-fileinput-item-wrapper")),
    input: input && !input.matches(":disabled") ? input : null,
  };
}

export function uploadCoverFile(input: HTMLInputElement, file: File, onProgress: (percent: number) => void): Promise<void> {
  const block = input.closest("#bx_file_picture_block");
  if (!block) return Promise.reject(new Error("Поле обложки недоступно."));

  return new Promise((resolve, reject) => {
    let uploadStarted = false;
    const finish = (error?: Error) => {
      observer.disconnect();
      clearTimeout(timer);
      if (error) reject(error);
      else resolve();
    };
    const check = () => {
      if (block.querySelector(".adm-fileinput-item-error, .adm-fileinput-drag-area-error")) {
        finish(new Error("Битрикс отклонил загрузку обложки."));
        return;
      }

      // The widget replaces its placeholder with a submit value after the upload response.
      const uploading = Boolean(block.querySelector(".adm-fileinput-item-uploading"));
      uploadStarted ||= uploading;
      const progress = block.querySelector<HTMLElement>('.adm-fileinput-item-uploading [id$="Progress"]')?.style.width;
      if (progress?.endsWith("%")) onProgress(Math.max(0, Math.min(100, Number.parseFloat(progress))));
      const temporaryFile = block.querySelector('input[name="PICTURE[tmp_name]"][value]:not([value=""], :disabled)');
      const uploadedReference = uploadStarted && block.querySelector('input[name="PICTURE"][value]:not([value=""], [value="0"], :disabled)');
      if (!uploading && (temporaryFile || uploadedReference)) finish();
    };
    const observer = new MutationObserver(check);
    const timer = setTimeout(() => finish(new Error("Битрикс пока не подтвердил загрузку обложки. Проверьте поле «Изображение».")), 30000);
    observer.observe(block, { subtree: true, childList: true, attributes: true, attributeFilter: ["class", "name", "value", "disabled", "style"] });

    try {
      const transfer = new DataTransfer();
      transfer.items.add(file);
      input.files = transfer.files;
      input.dispatchEvent(new Event("change", { bubbles: true }));
      check();
    } catch {
      finish(new Error("Не удалось передать файл загрузчику обложки."));
    }
  });
}
