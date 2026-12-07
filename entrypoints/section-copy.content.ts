import { browser } from "wxt/browser";
import {
  getSourceEditorRequest,
  getSourcePageForCode,
  getSourceUrl,
  SECTION_EDITOR_PATH,
  SEO_TITLE_FIELD,
  SOURCE_CATALOG_IBLOCK_ID,
  SOURCE_ORIGIN,
  SOURCE_REQUEST,
  TARGET_ORIGIN,
  type SourceColumn,
  type SourceEditorRequest,
  type SourceRequest,
  type SourceResponse,
} from "../src/features/site-enhancements/section-copy/source";
import { attachDrawingFile, getDrawingField } from "../src/features/site-enhancements/section-copy/drawing-field";
import { getCoverField, uploadCoverFile } from "../src/features/site-enhancements/section-copy/cover-field";
import { createSectionPropertyChoices } from "../src/features/site-enhancements/section-copy/property-choices";
import { findSectionPropertyOptions, type SectionPropertyOption } from "../src/features/site-enhancements/section-copy/property-matching";
import "../src/features/site-enhancements/section-copy/copy-button.css";
import { createPageNotice } from "../src/shared/ui/page-notice";

const TABLE_PROPERTIES = "UF_PROPS_PRODUCT_T";
const PRODUCT_PROPERTIES = "UF_PROPS_INSIDE_T";
const COPY_LABEL = "Копировать с CNC1";

export default defineContentScript({
  matches: [`${TARGET_ORIGIN}${SECTION_EDITOR_PATH}*`],
  runAt: "document_idle",
  main(ctx) {
    if (location.pathname !== SECTION_EDITOR_PATH) return;
    const form = document.querySelector<HTMLFormElement>('form[id^="form_section_"]');
    const save = form?.querySelector<HTMLInputElement>('input[type="submit"][name="save"]');
    const id = new URLSearchParams(location.search).get("ID") ?? form?.querySelector<HTMLInputElement>('input[name="ID"]')?.value;
    if (!form || !save || !(Number(id) > 0)) return;
    if (!form.querySelector(`[name^="${TABLE_PROPERTIES}["], [name^="${PRODUCT_PROPERTIES}["], [name="UF_SECTION_DESCR"], [name="UF_CHERTEZH"], #bx_file_picture_block`)) return;

    const button = document.createElement("button");
    button.type = "button";
    button.className = "adm-btn cnc1-section-copy-button";
    button.textContent = COPY_LABEL;
    const notice = createPageNotice(document);
    const propertyChoices = createSectionPropertyChoices(form);
    save.insertAdjacentElement("afterend", button);
    ctx.onInvalidated(() => {
      button.remove();
      notice.remove();
      propertyChoices.remove();
    });

    let askForUrl = false;
    button.addEventListener("click", async () => {
      button.style.minInlineSize = `${button.getBoundingClientRect().width}px`;
      button.disabled = true;
      button.setAttribute("aria-busy", "true");
      let displayedProgress = -1;
      const setProgress = (label: string, percent: number) => {
        if (!Number.isFinite(percent)) return;
        displayedProgress = Math.max(displayedProgress, Math.floor(percent));
        const text = `${label} ${displayedProgress}%`;
        if (button.textContent !== text) button.textContent = text;
      };
      setProgress("Ищу раздел…", 5);
      try {
        const code = form.querySelector<HTMLInputElement>('input[name="CODE"]')?.value.trim() ?? "";
        let indexedSource: Promise<URL | null> | undefined;
        const getIndexedSource = () => indexedSource ??= findSitemapSource(code);
        const sitePath = document.querySelector<HTMLAnchorElement>("a.adm-header-btn-site")?.href;
        const backUrl = new URLSearchParams(location.search).get("back_url_pub");
        const suggested = getSourcePageForCode(sitePath, code) ?? getSourcePageForCode(backUrl, code);
        const automatic = askForUrl ? null : suggested?.href ?? await findSource(form, code, () => setProgress("Ищу раздел…", 10), getIndexedSource);
        if (!ctx.isValid || !form.isConnected) return;

        if (!automatic) setProgress("Жду ссылку…", 10);
        const input = automatic ?? window.prompt("Ссылка на витрину или форму раздела CNC1", suggested?.href ?? "");
        if (input === null) return;
        const sourceLink = input.trim();
        const sourceRequest = getSourceUrl(sourceLink, "page") ?? getSourceEditorRequest(sourceLink);
        if (!sourceRequest) {
          notice.show("error", "Проверьте ссылку", ["Укажите ссылку на раздел каталога CNC1 или на его форму в админке."]);
          return;
        }
        notice.hide();
        const showReading = (percent: number) => setProgress("Читаю данные…", percent);
        showReading(15);
        const source = sourceRequest instanceof URL
          ? await readSection(sourceRequest, () => showReading(22)).catch(async (error: unknown) => {
              if (!automatic || !(error instanceof SourcePageUnavailable)) throw error;
              setProgress("Ищу раздел…", 15);
              const fromSitemap = await getIndexedSource();
              if (!fromSitemap || fromSitemap.href === sourceRequest.href) throw error;
              showReading(15);
              return readSection(fromSitemap, () => showReading(22));
            })
          : await readEditorSection(sourceRequest);
        showReading(30);
        askForUrl = Boolean(source.notice);
        const drawing = getDrawingField(form);
        let file: File | undefined;
        let pictureNote = drawing.filled ? "Фотография уже есть в форме." : "Фотография на CNC1 не найдена.";
        let hasWarning = !source.image && !drawing.filled;
        if (source.image && !drawing.filled) {
          if (!drawing.input) {
            pictureNote = "Поле загрузки фотографии недоступно.";
            hasWarning = true;
          } else {
            try {
              file = await readImage(source.image);
            } catch (error) {
              pictureNote = `Фотография: ${error instanceof Error ? error.message : "ошибка загрузки"}`;
              hasWarning = true;
            }
          }
        }

        if (!ctx.isValid || !form.isConnected) return;
        setProgress("Копирую в форму…", 60);
        const description = form.querySelector<HTMLTextAreaElement>('textarea[name="UF_SECTION_DESCR"]');
        let descriptionNote = source.description ? "Описание уже заполнено или поле недоступно." : "Описание на CNC1 не найдено.";
        if (source.description && description && !description.disabled && !description.value.trim()) {
          setValue(description, source.description);
          descriptionNote = "Описание заполнено.";
        }
        if (file) {
          try {
            const current = getDrawingField(form);
            if (current.filled) pictureNote = "Фотография уже есть в форме.";
            else if (current.input && attachDrawingFile(form, current.input, file)) pictureNote = "Фотография чертежа добавлена.";
            else throw new Error("Фотография не принята загрузчиком.");
          } catch {
            pictureNote = "Битрикс не принял фотографию через загрузчик.";
            hasWarning = true;
          }
        }

        const properties = source.notice ? [{ message: source.notice, warning: true }] : [
          copyProperties(form, TABLE_PROPERTIES, source.columns, "Колонки", propertyChoices),
          copyProperties(form, PRODUCT_PROPERTIES, source.details, "Карточка товара", propertyChoices),
          copySeoTitle(form, source.seoTitle),
        ];
        setProgress("Копирую в форму…", 75);
        let coverNote = source.notice ? "Обложка доступна из формы раздела CNC1." : "Обложка на CNC1 не задана.";
        if (source.cover) {
          const cover = getCoverField(form);
          if (cover.alreadySelected) coverNote = "Обложка уже выбрана в форме.";
          else {
            try {
              if (!cover.input) throw new Error("Поле «Изображение» недоступно.");
              const showCoverProgress = (percent: number) => setProgress("Загружаю обложку…", percent);
              showCoverProgress(75);
              const coverFile = await readImage(source.cover);
              if (!ctx.isValid || !form.isConnected) return;
              showCoverProgress(85);

              const current = getCoverField(form);
              if (current.alreadySelected) coverNote = "Обложка уже выбрана в форме.";
              else {
                if (!current.input) throw new Error("Поле «Изображение» недоступно.");
                await uploadCoverFile(current.input, coverFile, (percent) => showCoverProgress(85 + percent * 0.14));
                coverNote = "Обложка добавлена.";
              }
            } catch (error) {
              coverNote = `Обложка: ${error instanceof Error ? error.message : "ошибка загрузки"}`;
              hasWarning = true;
            }
          }
        }
        if (!ctx.isValid || !form.isConnected) return;
        hasWarning ||= properties.some((result) => result.warning);
        setProgress(hasWarning ? "С замечаниями" : "Готово", 100);
        await new Promise<void>((resolve) => setTimeout(resolve, 250));
        if (!ctx.isValid || !form.isConnected) return;
        notice.show(hasWarning ? "warning" : "complete", hasWarning ? "Копирование с замечаниями" : "Копирование завершено", [
          descriptionNote,
          pictureNote,
          coverNote,
          ...properties.map((result) => result.message),
        ]);
      } catch (error) {
        askForUrl = true;
        notice.show("error", "Ошибка копирования с CNC1", [error instanceof Error ? error.message : "Попробуйте ещё раз."]);
      } finally {
        button.textContent = COPY_LABEL;
        button.removeAttribute("aria-busy");
        button.style.removeProperty("min-inline-size");
        button.disabled = false;
      }
    });
  },
});

class SourcePageUnavailable extends Error {}

async function findSource(
  form: HTMLFormElement,
  code: string,
  onSearch: () => void,
  getIndexedSource: () => Promise<URL | null>,
): Promise<string | null> {
  if (!code) return null;
  const found = await requestSource({ kind: "find", code }).catch(() => null);
  if (found && "sourceUrl" in found && (found.sourceUrl || found.ambiguous)) return found.sourceUrl;

  onSearch();
  const name = form.querySelector<HTMLInputElement>('input[name="NAME"]')?.value.trim();
  const result = await requestSource({ kind: "search", query: name || code }).catch(() => null);
  if (result && "html" in result) {
    const page = new DOMParser().parseFromString(result.html, "text/html");
    const matches = new Set(Array.from(page.querySelectorAll("a[href]")).flatMap((anchor) => {
      const url = getCatalogLink(anchor.getAttribute("href"));
      const match = getSourcePageForCode(url?.href, code);
      return match ? [match.href] : [];
    }));
    if (matches.size === 1) return matches.values().next().value ?? null;
  }
  return (await getIndexedSource())?.href ?? null;
}

async function findSitemapSource(code: string): Promise<URL | null> {
  if (!code) return null;
  const found = await requestSource({ kind: "sitemap", code }).catch(() => null);
  return found && "sourceUrl" in found && found.sourceUrl ? getSourceUrl(found.sourceUrl, "page") : null;
}

function getCatalogLink(href: string | null) {
  if (!href) return null;
  return getSourceUrl(href.startsWith("/catalog/") ? `${SOURCE_ORIGIN}${href}` : href, "page");
}

async function requestSource(request: SourceRequest) {
  const result = await browser.runtime.sendMessage({ type: SOURCE_REQUEST, ...request }) as SourceResponse | undefined;
  if (!result) throw new Error("Расширение не получило ответ на запрос CNC1.");
  if ("error" in result) throw new Error(result.error);
  return result;
}

async function readEditorSection(request: SourceEditorRequest) {
  const result = await requestSource(request);
  if (!("editor" in result)) throw new Error("CNC1 не вернул форму раздела.");
  const cover = result.editor.cover.startsWith("/") ? `${SOURCE_ORIGIN}${result.editor.cover}` : result.editor.cover;
  return {
    description: result.editor.description,
    image: getSourceUrl(result.editor.picture, "image"),
    cover: getSourceUrl(cover, "image"),
    columns: result.editor.columns,
    details: result.editor.details,
    seoTitle: result.editor.seoTitle,
    notice: "",
  };
}

async function readSection(url: URL, onPageRead: () => void) {
  const result = await requestSource({ kind: "page", url: url.href }).catch((error: unknown) => {
    throw new SourcePageUnavailable(error instanceof Error ? error.message : "CNC1 не вернул страницу каталога.");
  });
  if (!("html" in result)) throw new SourcePageUnavailable("CNC1 не вернул страницу каталога.");
  onPageRead();
  const page = new DOMParser().parseFromString(result.html, "text/html");
  const groups = Array.from(page.querySelectorAll(".grouped_list__item")).filter((group) => {
    const href = group.querySelector(".section_info .section_name a[href]")?.getAttribute("href") ?? null;
    return getCatalogLink(href)?.href === url.href;
  });
  const group = groups.length === 1 ? groups[0] : null;
  const href = group?.querySelector(".section_info .section_img a[href]")?.getAttribute("href");
  const fallback = {
    description: group?.querySelector(".section_info .section_description > :not(.section_name)")?.textContent?.trim() ?? "",
    image: href ? getSourceUrl(new URL(href, url).href, "image") : null,
    cover: null,
    columns: [] as SourceColumn[],
    details: [] as SourceColumn[],
    seoTitle: "",
  };

  const canonical = page.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.getAttribute("href") ?? null;
  const canonicalMatches = getCatalogLink(canonical)?.href === url.href;
  const filter = canonicalMatches
    ? Array.from(page.scripts, (script) => script.textContent?.match(
        /\bvar\s+filter\s*=\s*\{\s*"IBLOCK_ID"\s*:\s*"?(\d+)"?\s*,\s*"SECTION_ID"\s*:\s*"?(\d+)"?\s*\}/,
      )).find(Boolean)
    : null;
  const code = url.pathname.split("/").at(-2);
  if (code && (!canonical || canonicalMatches)) {
    const sectionId = filter?.[2] ?? await getSectionIdFromParent(url);
    if (!sectionId && !group) throw new SourcePageUnavailable("На витрине CNC1 не найдена форма этого раздела.");
    if (!sectionId) return { ...fallback, notice: "Для переноса свойств и SEO укажите прямую ссылку на форму раздела CNC1." };
    try {
      const source = await readEditorSection({
        kind: "editor", iblockId: filter?.[1] ?? SOURCE_CATALOG_IBLOCK_ID, sectionId, code: decodeURIComponent(code),
      });
      return {
        ...source,
        description: source.description || fallback.description,
        image: source.image ?? fallback.image,
      };
    } catch (error) {
      if (group) return { ...fallback, notice: error instanceof Error ? error.message : "Форма CNC1 недоступна." };
      throw error;
    }
  }
  if (group) return { ...fallback, notice: "Для переноса свойств и SEO укажите прямую ссылку на форму раздела CNC1." };
  throw new SourcePageUnavailable("На витрине CNC1 не найдены настройки раздела.");
}

async function getSectionIdFromParent(url: URL): Promise<string | null> {
  const result = await requestSource({ kind: "parent", url: url.href }).catch(() => null);
  if (!result || !("html" in result)) return null;

  const parent = new DOMParser().parseFromString(result.html, "text/html");
  const links = parent.querySelectorAll(
    '.catalog_section_list a.item_block_href[data-id], .catalog_section_list .section_item[id^="bx_"] .section_info .name > a[href]',
  );
  const sectionIds = new Set(Array.from(links).flatMap((link) => {
    if (getCatalogLink(link.getAttribute("href"))?.href !== url.href) return [];
    const id = link.getAttribute("data-id") ?? link.closest(".section_item")?.id.match(/^bx_\d+_([1-9]\d*)$/)?.[1];
    return id && /^[1-9]\d*$/.test(id) ? [id] : [];
  }));
  return sectionIds.size === 1 ? sectionIds.values().next().value ?? null : null;
}

async function readImage(preview: URL) {
  const original = preview.pathname.replace(/^\/upload\/resize_cache\/(uf\/[^/]+)\/[^/]+\/([^/]+)$/, "/upload/$1/$2");
  const url = new URL(original, preview);
  const result = await requestSource({ kind: "image", url: url.href });
  if (!("base64" in result)) throw new Error("CNC1 не вернул файл изображения.");
  const name = decodeURIComponent(url.pathname.split("/").at(-1) || "section-image");
  return new File([Uint8Array.from(atob(result.base64), (char) => char.charCodeAt(0))], name, { type: result.mime });
}

function notifyChange(control: HTMLElement) {
  control.dispatchEvent(new Event("input", { bubbles: true }));
  control.dispatchEvent(new Event("change", { bubbles: true }));
}

function setValue(control: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement, value: string) {
  control.value = value;
  notifyChange(control);
}

function copySeoTitle(form: HTMLFormElement, title: string) {
  if (!title) return { message: "SEO: свой заголовок раздела на CNC1 не задан.", warning: false };

  const unavailable = { message: "SEO: поле «Заголовок раздела» недоступно.", warning: true };
  const custom = form.querySelector<HTMLInputElement>(`input[type="checkbox"][name="${SEO_TITLE_FIELD}[INHERITED]"]`);
  const field = form.querySelector<HTMLTextAreaElement>(`textarea[name="${SEO_TITLE_FIELD}[TEMPLATE]"]`);
  if (!custom || !field || custom.matches(":disabled") || field.matches(":disabled")) return unavailable;
  if (custom.checked && field.value.trim()) return { message: "SEO: свой заголовок раздела уже задан.", warning: false };

  const wasCustom = custom.checked;
  if (!wasCustom) custom.click();
  if (!custom.checked || field.readOnly) {
    if (!wasCustom && custom.checked) custom.click();
    return unavailable;
  }
  setValue(field, title);
  const clearValues = form.querySelector<HTMLInputElement>('input[type="checkbox"][name="IPROPERTY_CLEAR_VALUES"]');
  if (clearValues && !clearValues.checked && !clearValues.matches(":disabled")) clearValues.click();
  return { message: "SEO: заголовок раздела добавлен.", warning: false };
}

function copyProperties(
  form: HTMLFormElement,
  prefix: string,
  columns: SourceColumn[],
  label: string,
  choices: ReturnType<typeof createSectionPropertyChoices>,
) {
  if (columns.length === 0) return { message: `${label}: на CNC1 список пуст.`, warning: false };

  const selects = () => Array.from(form.querySelectorAll<HTMLSelectElement>(`select[name^="${prefix}["][name$="[VALUE]"]`));
  const add = form.querySelector<HTMLInputElement>(`input[type="button"][onclick*="'${prefix}'"]`);
  const options = Array.from(selects()[0]?.options ?? [])
    .filter((option) => option.value && option.value !== "-" && !option.matches(":disabled"))
    .map((option) => ({ code: option.value, label: option.textContent?.trim() || option.value }));
  if (!add || options.length === 0) return { message: `${label}: редактор Битрикса недоступен.`, warning: true };

  const columnInput = (select: HTMLSelectElement, field: "NAME" | "SORT") =>
    form.elements.namedItem(select.name.replace(/\[VALUE\]$/, `[${field}]`)) as HTMLInputElement | null;
  const hasSelection = (select: HTMLSelectElement) => Boolean(select.value && select.value !== "-");
  const sourceCodes = new Set(columns.map(({ code }) => code));
  const existingSorts = selects()
    .filter((select) => hasSelection(select) || choices.sourceCode(select))
    .map((select) => Number(columnInput(select, "SORT")?.value) || 0);
  let sort = Math.max(0, ...existingSorts);
  let added = 0;
  let present = 0;
  let awaitingChoice = 0;
  const skipped: string[] = [];

  const track = (select: HTMLSelectElement, code: string, title: string, options: SectionPropertyOption[]) => {
    choices.track(select, {
      source: { code, label: `${title} (${code})` },
      options,
      isUsed: (value) => selects().some((other) => other !== select && other.value === value),
      apply: (value) => setValue(select, value),
    });
  };

  for (const { title, code, propertyName } of columns) {
    const candidates = findSectionPropertyOptions(code, title, options, propertyName);
    const exact = candidates[0]?.code === code;
    const rows = selects();
    const existing = rows.find((select) => choices.sourceCode(select) === code) ??
      rows.find((select) => select.value === code) ??
      rows.find((select) => !choices.sourceCode(select) && !sourceCodes.has(select.value) &&
        candidates.some((option) => option.code === select.value));
    if (existing) {
      track(existing, code, title, candidates);
      if (hasSelection(existing)) present += 1;
      else awaitingChoice += 1;
      continue;
    }
    if (!candidates.length) {
      skipped.push(`${title} (${code})`);
      continue;
    }

    const empty = () => selects().find((select) => !select.disabled && !hasSelection(select) && !choices.sourceCode(select));
    if (!empty()) add.click();
    const select = empty();
    const nameInput = select && columnInput(select, "NAME");
    const sortInput = select && columnInput(select, "SORT");
    if (!select || !nameInput || !sortInput || (exact && !Array.from(select.options).some((item) => item.value === code))) {
      skipped.push(title);
      continue;
    }

    sort += 100;
    if (exact) setValue(select, code);
    setValue(nameInput, title);
    setValue(sortInput, String(sort));
    track(select, code, title, candidates);
    if (exact) added += 1;
    else awaitingChoice += 1;
  }

  const alreadyPresent = present ? `, уже в форме ${present}` : "";
  const review = awaitingChoice ? ` Выберите свойство через «!» (${awaitingChoice}).` : "";
  const details = skipped.length ? ` Пропущено: ${skipped.join(", ")}.` : "";
  return { message: `${label}: добавлено ${added}${alreadyPresent}.${review}${details}`, warning: skipped.length > 0 || awaitingChoice > 0 };
}
