// covers: test-strategy.md §1 (fixed test time zone, recorded in architecture.md §8)
describe('test setup', () => {
  it('runs tests in the Europe/London time zone', () => {
    expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toBe('Europe/London');
    expect(new Date('2026-07-01T12:00:00Z').getTimezoneOffset()).toBe(-60);
  });
});
