import { hello } from '../src/index';
import { describe, it, expect } from 'vitest';

describe('hello', () => {
  it('greets the given name', () => {
    expect(hello('world')).toBe('Hello, world!');
  });
});
