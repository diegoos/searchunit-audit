import { getPublicSuffix } from 'tldts';
// ceiling: tldts private trie at dist/es6/src/data/trie.js (nodeFlags 1 ICANN, 2 private); upgrade: drop the walk if tldts exposes rules under a host
import {
  edgeChild,
  edgeLength,
  edgeStart,
  labelText,
  nodeFlags,
  rulesRoot,
} from 'tldts/dist/es6/src/data/trie.js';

const SUFFIX = { allowPrivateDomains: true };

const edgeLabel = labelsOf();

function labelsOf(): string[] {
  const labels: string[] = [];
  let offset = 0;

  for (const length of edgeLength) {
    labels.push(labelText.slice(offset, offset + length));
    offset += length;
  }

  return labels;
}

function childrenOf(node: number): number[] {
  const from = edgeStart[node] ?? 0;
  const to = edgeStart[node + 1] ?? 0;
  const children: number[] = [];

  for (let edge = from; edge < to; edge += 1) {
    const child = edgeChild[edge];

    if (child !== undefined) {
      children.push(child);
    }
  }

  return children;
}

/** Exact label path from the right. A `*` edge is not a match for this host. */
function nodeFor(host: string): number | undefined {
  let node = rulesRoot;

  for (const label of host.split('.').toReversed()) {
    const from = edgeStart[node] ?? 0;
    const to = edgeStart[node + 1] ?? 0;
    let child: number | undefined;

    for (let edge = from; edge < to; edge += 1) {
      if (edgeLabel[edge] === label) {
        child = edgeChild[edge];
        break;
      }
    }

    if (child === undefined) {
      return undefined;
    }

    node = child;
  }

  return node;
}

function ruleUnder(node: number): boolean {
  const stack = childrenOf(node);

  while (stack.length > 0) {
    const current = stack.pop();

    if (current === undefined) {
      continue;
    }

    if (nodeFlags[current] !== 0) {
      return true;
    }

    stack.push(...childrenOf(current));
  }

  return false;
}

/** True when an ICANN or private public-suffix rule equals `host` or sits under it. */
export function publicSuffixCovers(host: string): boolean {
  if (getPublicSuffix(host, SUFFIX) === host) {
    return true;
  }

  const node = nodeFor(host);

  if (node === undefined) {
    return false;
  }

  return nodeFlags[node] !== 0 || ruleUnder(node);
}
