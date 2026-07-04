// index-builder.js
//
// Pure logic for turning an ordered list of parsed trace events (see
// src/parser.js) into the on-disk index structure that `dotwhy why` reads
// from. Takes no dependency on the filesystem, the clock, or anything else
// non-deterministic, so it can be unit tested with plain synthetic input.

/**
 * @typedef {{file: string, line: number, kind: 'export'|'alias'|'path', name: string, value: string}} TraceEvent
 */

/**
 * Build the lookup index from an ordered array of trace events.
 *
 * The resulting shape:
 *   {
 *     entries: {
 *       PATH: {
 *         name: "PATH",
 *         history: [{ file, line, kind, value, order }, ...],
 *         final: { file, line, kind, value, order }
 *       },
 *       ...
 *     }
 *   }
 *
 * `order` reflects the position of the event in the input array, i.e. the
 * order things actually executed in during the trace -- not the raw line
 * number of any single file, since a sourced file's line numbers restart
 * relative to itself.
 *
 * @param {TraceEvent[]} events
 */
export function buildIndex(events) {
  const entries = {};

  events.forEach((event, position) => {
    const { file, line, kind, name, value } = event;
    const record = { file, line, kind, value, order: position };

    if (!entries[name]) {
      entries[name] = { name, history: [] };
    }
    entries[name].history.push(record);
  });

  for (const entry of Object.values(entries)) {
    entry.final = entry.history[entry.history.length - 1];
  }

  return { entries };
}
