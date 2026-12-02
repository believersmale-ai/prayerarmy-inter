// Exact monetary primitives for future finance endpoints. Never use floating point arithmetic.
export function parseGhs(value) {
  if (typeof value !== 'string' || !/^(?:0|[1-9][0-9]{0,9})(?:\.[0-9]{1,2})?$/.test(value)) {
    throw new TypeError('Enter a valid GHS amount with at most two decimal places');
  }
  const [whole, fraction = ''] = value.split('.');
  const pesewas = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
  if (pesewas <= 0n) throw new RangeError('Amount must be positive');
  return pesewas;
}
export function formatGhs(pesewas) {
  if (typeof pesewas !== 'bigint') throw new TypeError('Expected integer pesewas');
  const absolute = pesewas < 0n ? -pesewas : pesewas;
  return (pesewas < 0n ? '-' : '') + (absolute / 100n).toString() + '.' + (absolute % 100n).toString().padStart(2, '0');
}
