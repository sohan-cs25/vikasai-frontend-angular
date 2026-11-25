import { render } from '@testing-library/angular';
import { AppComponent } from './app.component';

// Toolchain smoke test (T-001): the unit runner, TestBed and Angular Testing Library work.
// Screens and their requirement tests start in T-101.
describe('AppComponent', () => {
  it('renders the router outlet', async () => {
    const { container } = await render(AppComponent);
    expect(container.querySelector('router-outlet')).not.toBeNull();
  });
});
