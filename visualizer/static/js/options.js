import { $ } from "./util.js";

export function checked(name) {
  return document.querySelector(`input[name="${name}"]:checked`)?.value;
}

export function check(name, value) {
  const input = document.querySelector(`input[name="${name}"][value="${value}"]`);
  if (input) input.checked = true;
}

export function setupOptions(groups, params, onChange) {
  for (const [name, group] of Object.entries(groups)) {
    const label = group.label ?? ((v) => v);
    $(group.container).innerHTML = group.values
      .map((v) => {
        const id = group.id ? ` id="${group.id(v)}"` : "";
        return `<label${id}><input type="radio" name="${name}" value="${v}">${label(v)}</label>`;
      })
      .join("");
    const wanted = params.get(name);
    check(name, group.values.includes(wanted) ? wanted : group.default);
    $(group.container).addEventListener("change", () => onChange(name));
  }
}

export function syncUrl(values) {
  const params = new URLSearchParams(Object.entries(values).filter(([, v]) => v != null));
  history.replaceState(null, "", `?${params}`);
}
