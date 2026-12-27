// Large transcripts and the Chat editor's attachments span multiple encrypted
// frames. All chunks of one frame are sent on the same ordered session.
const segment = 108_000;
export function* splitFrames(message) {
  const text = JSON.stringify(message);
  if (text.length <= segment) {
    yield message;
    return;
  }
  for (let i = 0; i < text.length; i += segment) {
    yield {
      type: "chunk",
      text: text.slice(i, i + segment),
      last: i + segment >= text.length,
    };
  }
}

export function assembleFrames(limit) {
  let size = 0,
    chunks = [];
  return (part) => {
    if (part.type !== "chunk") {
      if (size) throw new Error("Interrupted Agents message.");
      return part;
    }
    if (
      !part.text ||
      typeof part.text !== "string" ||
      part.text.length > segment ||
      typeof part.last !== "boolean" ||
      (!part.last && part.text.length !== segment) ||
      (size += part.text.length) > limit
    )
      throw new Error("Invalid Agents message size.");
    chunks.push(part.text);
    if (!part.last) return;
    const data = JSON.parse(chunks.join(""));
    size = 0;
    chunks = [];
    if (!data || typeof data.type !== "string" || data.type === "chunk")
      throw new Error("Invalid Agents message.");
    return data;
  };
}
