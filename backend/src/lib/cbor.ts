/**
 * Minimal RFC 8949 CBOR decoder in pure TypeScript for WebAuthn attestationObject
 * and COSE Public Key parsing (zero external dependencies).
 */

import { bytesToUtf8 } from './crypto.ts'

export type CborValue =
  | number
  | string
  | Uint8Array<ArrayBuffer>
  | boolean
  | null
  | undefined
  | CborValue[]
  | Map<string | number, CborValue>

interface DecodeState {
  bytes: Uint8Array
  view: DataView
  offset: number
}

function readUint(state: DecodeState, additionalInfo: number): number {
  if (additionalInfo < 24) {
    return additionalInfo
  }
  if (additionalInfo === 24) {
    ensureAvailable(state, 1)
    const val = state.view.getUint8(state.offset)
    state.offset += 1
    return val
  }
  if (additionalInfo === 25) {
    ensureAvailable(state, 2)
    const val = state.view.getUint16(state.offset, false)
    state.offset += 2
    return val
  }
  if (additionalInfo === 26) {
    ensureAvailable(state, 4)
    const val = state.view.getUint32(state.offset, false)
    state.offset += 4
    return val
  }
  if (additionalInfo === 27) {
    ensureAvailable(state, 8)
    const hi = state.view.getUint32(state.offset, false)
    const lo = state.view.getUint32(state.offset + 4, false)
    state.offset += 8
    const val = hi * 0x100000000 + lo
    if (!Number.isSafeInteger(val)) {
      throw new Error('CBOR 64-bit integer exceeds JS safe integer range')
    }
    return val
  }
  throw new Error(`Unsupported CBOR additional info: ${additionalInfo}`)
}

function ensureAvailable(state: DecodeState, length: number): void {
  if (state.offset + length > state.bytes.byteLength) {
    throw new Error('Unexpected end of CBOR input')
  }
}

function decodeItem(state: DecodeState, depth: number): CborValue {
  if (depth > 32) {
    throw new Error('CBOR nesting depth exceeded')
  }
  ensureAvailable(state, 1)
  const initialByte = state.bytes[state.offset++]!
  const majorType = initialByte >> 5
  const additionalInfo = initialByte & 0x1f

  switch (majorType) {
    case 0: // Unsigned integer
      return readUint(state, additionalInfo)

    case 1: // Negative integer (-1 - n)
      return -1 - readUint(state, additionalInfo)

    case 2: {
      // Byte string
      const length = readUint(state, additionalInfo)
      ensureAvailable(state, length)
      const slice = new Uint8Array(new ArrayBuffer(length))
      slice.set(state.bytes.subarray(state.offset, state.offset + length))
      state.offset += length
      return slice
    }

    case 3: {
      // UTF-8 text string
      const length = readUint(state, additionalInfo)
      ensureAvailable(state, length)
      const slice = state.bytes.subarray(state.offset, state.offset + length)
      state.offset += length
      return bytesToUtf8(slice)
    }

    case 4: {
      // Array
      const length = readUint(state, additionalInfo)
      const result: CborValue[] = []
      for (let i = 0; i < length; i++) {
        result.push(decodeItem(state, depth + 1))
      }
      return result
    }

    case 5: {
      // Map
      const length = readUint(state, additionalInfo)
      const map = new Map<string | number, CborValue>()
      for (let i = 0; i < length; i++) {
        const key = decodeItem(state, depth + 1)
        const value = decodeItem(state, depth + 1)
        if (typeof key !== 'string' && typeof key !== 'number') {
          throw new Error('Unsupported non-primitive CBOR map key')
        }
        map.set(key, value)
      }
      return map
    }

    case 6: {
      // Semantic tag (skip tag number, decode tagged item)
      readUint(state, additionalInfo)
      return decodeItem(state, depth + 1)
    }

    case 7: {
      // Simple values
      if (additionalInfo === 20) return false
      if (additionalInfo === 21) return true
      if (additionalInfo === 22) return null
      if (additionalInfo === 23) return undefined
      throw new Error(`Unsupported CBOR simple/float value: ${additionalInfo}`)
    }

    default:
      throw new Error(`Invalid CBOR major type: ${majorType}`)
  }
}

export function decodeCbor(bytes: Uint8Array): { value: CborValue; bytesRead: number } {
  const state: DecodeState = {
    bytes,
    view: new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength),
    offset: 0,
  }
  const value = decodeItem(state, 0)
  return { value, bytesRead: state.offset }
}
