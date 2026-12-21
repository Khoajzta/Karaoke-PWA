export const copyTextToClipboard = async (
  text,
  clipboard = globalThis.navigator?.clipboard,
  documentRef = globalThis.document
) => {
  try {
    if (clipboard?.writeText) {
      await clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall back when clipboard permission or secure-context access is unavailable.
  }

  if (!documentRef?.body || typeof documentRef.execCommand !== "function") return false;

  let input;
  try {
    input = documentRef.createElement("textarea");
    input.value = text;
    input.setAttribute("readonly", "");
    input.style.position = "fixed";
    input.style.opacity = "0";
    input.style.pointerEvents = "none";
    documentRef.body.appendChild(input);
    input.focus();
    input.select();
    input.setSelectionRange(0, input.value.length);
    return Boolean(documentRef.execCommand("copy"));
  } catch {
    return false;
  } finally {
    input?.remove?.();
  }
};
