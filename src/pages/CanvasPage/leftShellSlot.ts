export function syncLeftShellSlot(
  portalTarget: HTMLElement | null,
  keepOpen = false,
): void {
  if (!portalTarget) return
  const active =
    keepOpen ||
    Boolean(
      portalTarget.querySelector(
        '[data-my-assets-open="true"], [data-flow-templates-open="true"]',
      ),
    )
  if (active) portalTarget.setAttribute('data-my-assets-shell-active', 'true')
  else portalTarget.removeAttribute('data-my-assets-shell-active')
}
