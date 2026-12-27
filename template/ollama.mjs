#!/usr/bin/env node
// Small Ollama client for local story and production assistance.
// Usage: node ollama.mjs check | models | chat [--model name] <prompt>

const host = (process.env.OLLAMA_HOST ?? 'http://127.0.0.1:11434').replace(/\/+$/, '')
const defaultModel = process.env.OLLAMA_MODEL ?? 'qwen3:8b'
const [command = 'help', ...args] = process.argv.slice(2)

async function request(route, options) {
  let response
  try {
    response = await fetch(`${host}${route}`, {
      ...options,
      signal: AbortSignal.timeout(300_000),
      headers: { 'content-type': 'application/json', ...(options?.headers ?? {}) },
    })
  } catch (error) {
    throw new Error(`Cannot reach Ollama at ${host}. Start Ollama with "ollama serve". ${error.message}`)
  }
  if (!response.ok) throw new Error(`Ollama returned HTTP ${response.status}: ${await response.text()}`)
  return response.json()
}

function usage() {
  console.log(`Ollama connection for roblox-shorts

Commands:
  node ollama.mjs check
  node ollama.mjs models
  node ollama.mjs chat [--model name] <prompt>

Settings:
  OLLAMA_HOST   API address (default: http://127.0.0.1:11434)
  OLLAMA_MODEL  default chat model (default: qwen3:8b)`)
}

try {
  if (command === 'check') {
    const data = await request('/api/tags')
    const models = data.models ?? []
    console.log(`Connected to Ollama at ${host}`)
    if (!models.length) console.log('No local models found. Install one with: ollama pull qwen3:8b')
    else {
      console.log(`Available models (${models.length}):`)
      for (const model of models) console.log(`  ${model.name}`)
      console.log(`Default model: ${defaultModel}${models.some((model) => model.name === defaultModel) ? '' : ' (not downloaded)'}`)
    }
  } else if (command === 'models') {
    const data = await request('/api/tags')
    for (const model of data.models ?? []) console.log(`${model.name}\t${model.details?.parameter_size ?? ''}\t${model.size ?? ''}`)
  } else if (command === 'chat') {
    let model = defaultModel
    const modelFlag = args.indexOf('--model')
    if (modelFlag !== -1) {
      if (!args[modelFlag + 1]) throw new Error('--model needs a model name')
      model = args[modelFlag + 1]
      args.splice(modelFlag, 2)
    }
    const prompt = args.join(' ').trim()
    if (!prompt) throw new Error('Give a prompt. Example: node ollama.mjs chat "Give me three Roblox short ideas"')
    const data = await request('/api/chat', {
      method: 'POST',
      body: JSON.stringify({ model, stream: false, messages: [{ role: 'user', content: prompt }] }),
    })
    console.log(data.message?.content ?? '')
  } else usage()
} catch (error) {
  console.error(`Ollama: ${error.message}`)
  process.exitCode = 1
}
