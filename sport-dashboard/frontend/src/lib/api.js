async function request(method, path, body) {
  let response
  try {
    response = await fetch(`/api${path}`, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    })
  } catch {
    throw new Error('Das Backend ist nicht erreichbar.')
  }
  if (response.status === 204) return null
  const data = await response.json().catch(() => null)
  if (response.ok) return data
  if (response.status === 422) throw new Error('Mindestens ein Wert liegt außerhalb des erlaubten Bereichs.')
  throw new Error(typeof data?.detail === 'string' ? data.detail : `Das Backend meldet Fehler ${response.status}.`)
}

export const api = {
  async loadAll() {
    const [days, workouts, settings] = await Promise.all([
      request('GET', '/days'),
      request('GET', '/workouts'),
      request('GET', '/settings'),
    ])
    return { days: new Map(days.map((d) => [d.date, d])), workouts, settings }
  },
  saveDay: (date, log) => request('PUT', `/daily-logs/${date}`, log),
  deleteDay: (date) => request('DELETE', `/daily-logs/${date}`),
  saveWorkout: (id, workout) =>
    id ? request('PUT', `/workouts/${id}`, workout) : request('POST', '/workouts', workout),
  deleteWorkout: (id) => request('DELETE', `/workouts/${id}`),
  saveSettings: (settings) => request('PUT', '/settings', settings),
}
