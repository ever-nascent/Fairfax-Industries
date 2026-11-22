// Serializes async work per key by chaining promises. Since the bot runs in a
// single process, this is enough to make read-modify-write sequences atomic and
// to stop concurrent writes from clobbering each other.
// Each key's last queued task, with its rejection swallowed.
const taskChains = new Map();

// Runs `task` once every earlier task for the same key has settled, and returns the promise of
// what `task` returns. A task that rejects still lets the next one run.
function withLock(key, task) {
  const earlierTasks = taskChains.get(key) ?? Promise.resolve();
  const queuedTask = earlierTasks.then(task, task);
  // Keep the chain alive even if a task rejects, so later work still runs.
  taskChains.set(key, queuedTask.catch(() => {}));
  return queuedTask;
}

module.exports = { withLock };
