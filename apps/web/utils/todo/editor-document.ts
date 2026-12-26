export function editorDocument(
  template: string,
  version: number,
  data: Record<string, unknown>,
) {
  const bootstrap = JSON.stringify(data).replaceAll("<", "\\u003c");
  return (
    template
      .replace(
        '<base href="/open-todo-zero/">',
        `<base href="/workspace-editor/${version}/">`,
      )
      // Task text can contain replacement sequences such as $& and $'.
      .replace(
        "<!--INBOX_TODO_BOOTSTRAP-->",
        () =>
          `<script type="application/json" id="inbox-todo-bootstrap">${bootstrap}</script>`,
      )
  );
}
