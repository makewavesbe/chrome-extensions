// Find the culprit: a guided halving test over the suspects (enabled
// extensions that may be switched off). Pure functions only; the panel stores
// the state in chrome.storage.local and applies desiredOff() to Chrome.
//
// State:
//   suspects   ids that may still be the culprit
//   cleared    ids ruled out; they stay off until the test ends
//   half       ids switched off in the current step (first half of suspects)
//   confirmed  true once a "works now" answer showed the culprit is a suspect
//   step       1-based step number
//   total      the "about M" steps announced at the start
//   verdict    null while testing, { culprit: id } or { none: true } at the end

function halvingEstimate(count) {
  return Math.max(1, Math.ceil(Math.log2(Math.max(1, count))));
}

function firstHalf(ids) {
  return ids.slice(0, Math.ceil(ids.length / 2));
}

function nextStep(state) {
  const { suspects, confirmed } = state;
  if (confirmed && suspects.length === 1) {
    return { ...state, half: [], verdict: { culprit: suspects[0] } };
  }
  if (!suspects.length) {
    return { ...state, half: [], verdict: { none: true } };
  }
  return { ...state, half: firstHalf(suspects), verdict: null };
}

function halvingStart(ids) {
  const suspects = [...new Set(ids)];
  return nextStep({
    suspects,
    cleared: [],
    half: [],
    confirmed: false,
    step: 1,
    total: halvingEstimate(suspects.length),
    verdict: null
  });
}

// works: the page works with this step's half switched off.
function halvingAnswer(state, works) {
  if (state.verdict) return state;
  const half = new Set(state.half);
  const rest = state.suspects.filter((id) => !half.has(id));
  const next = works
    ? {
        // The culprit is among the ones just switched off: they go back on
        // and are halved next; the ones that stayed on are ruled out.
        ...state,
        suspects: state.half,
        cleared: [...state.cleared, ...rest],
        confirmed: true
      }
    : {
        // Still broken with this half off: the culprit is among the ones
        // still on, and this half is ruled out.
        ...state,
        suspects: rest,
        cleared: [...state.cleared, ...state.half]
      };
  return nextStep({ ...next, step: state.step + 1 });
}

// Which ids must be off right now.
function desiredOff(state) {
  if (state.verdict?.culprit) return [state.verdict.culprit];
  if (state.verdict) return [];
  return [...state.cleared, ...state.half];
}

if (typeof module !== "undefined") {
  module.exports = { halvingStart, halvingAnswer, desiredOff, halvingEstimate };
}
