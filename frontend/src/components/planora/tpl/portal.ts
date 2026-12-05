/**
 * Template popovers, modals and drawers portal out of the page. They render
 * into this root, which carries the `.pl-tpl` scope (template styles and
 * tokens) without the page zoom: `.veil` and `.pop` zoom themselves.
 */
export function tplPortalRoot(): HTMLElement {
  let root = document.getElementById("pl-tpl-portal");
  if (!root) {
    root = document.createElement("div");
    root.id = "pl-tpl-portal";
    root.className = "pl-tpl pl-tpl-portal";
    document.body.appendChild(root);
  }
  return root;
}
