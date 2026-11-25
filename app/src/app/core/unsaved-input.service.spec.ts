// covers: FE-FND-4, AC-FE-FND-4, AC-FE-FND-12, FE-FND-2 (session end)
import { Component, inject } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { fireEvent, screen } from '@testing-library/angular';

import { renderWithApp } from '../../../testing/render';
import { server } from '../../../testing/msw/node';
import { meHandler, refreshSucceeds } from '../../../testing/msw/handlers/foundation';
import { requests } from '../../../testing/msw/requests';
import {
  ALL_PERMISSION_CODES,
  FAKE_EMAIL,
  FAKE_PASSWORD,
  fakeMe,
} from '../../../testing/fixtures/foundation';
import { AppComponent } from '../app.component';
import { SignInComponent } from '../features/foundation/sign-in.component';
import { authGuard } from './auth.guard';
import { SessionService } from './session.service';
import { UNSAVED_RESTORED_NOTICE, UnsavedInputService } from './unsaved-input.service';

/** A test form built with the shared form helper (UnsavedInputService.register). */
@Component({
  selector: 'app-test-form',
  imports: [ReactiveFormsModule, MatFormFieldModule, MatInputModule],
  template: `
    @if (restored()) {
      <p role="status">{{ notice }}</p>
    }
    <form [formGroup]="form">
      <mat-form-field>
        <mat-label>Title</mat-label>
        <input matInput formControlName="title" />
      </mat-form-field>
    </form>
  `,
})
class TestFormComponent {
  readonly notice = UNSAVED_RESTORED_NOTICE;
  readonly form = inject(NonNullableFormBuilder).group({ title: '' });
  readonly restored = inject(UnsavedInputService).register('test-form', this.form);
}

const routes = [
  { path: 'sign-in', component: SignInComponent },
  { path: 'rules/42', canActivate: [authGuard], component: TestFormComponent },
];

const UNSAVED = 'સાપ્તાહિક સૂચના (draft)';

async function signedInOnForm() {
  server.use(refreshSucceeds());
  await renderWithApp(AppComponent, { routes, initialRoute: '/rules/42' });
  const title = (await screen.findByLabelText('Title')) as HTMLInputElement;
  fireEvent.input(title, { target: { value: UNSAVED } });
}

/** A call gets 401 and the refresh fails: the session ends during use. */
async function endSession() {
  server.resetHandlers(); // refresh now answers 401 (no session cookie)
  TestBed.inject(SessionService)
    .refreshAccessToken()
    .subscribe({ error: () => undefined });
  expect(await screen.findByText('ⓘ Your session has ended. Please sign in again.')).toBeTruthy();
}

function signIn() {
  fireEvent.input(screen.getByLabelText('Email'), { target: { value: FAKE_EMAIL } });
  fireEvent.input(screen.getByLabelText('Password'), { target: { value: FAKE_PASSWORD } });
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
}

describe('Unsaved input across a session end (FE-FND-4)', () => {
  it('AC-FE-FND-4: the same user gets the input back with the notice, and nothing carrying it was sent', async () => {
    await signedInOnForm();
    await endSession();
    signIn();

    const title = (await screen.findByLabelText('Title')) as HTMLInputElement;
    expect(title.value).toBe(UNSAVED);
    expect(screen.getByRole('status').textContent).toContain(UNSAVED_RESTORED_NOTICE);
    // Only session calls happened: the input was never submitted automatically.
    expect(requests().every((r) => r.path.startsWith('/api/v1/auth/'))).toBe(true);
  });

  it('AC-FE-FND-12: a different user sees none of it, and cached data was cleared', async () => {
    const cleared = vi.fn();
    await signedInOnForm();
    TestBed.inject(SessionService).cleared$.subscribe(cleared);
    await endSession();
    expect(cleared).toHaveBeenCalled();
    server.use(
      meHandler(
        fakeMe(ALL_PERMISSION_CODES, {
          id: '00000000-0000-4000-8000-000000000002',
          email: 'test.user02@example.test',
          full_name: 'Test User 02',
        }),
      ),
    );
    signIn();

    const title = (await screen.findByLabelText('Title')) as HTMLInputElement;
    expect(title.value).toBe('');
    expect(screen.queryByText(UNSAVED_RESTORED_NOTICE)).toBeNull();
  });
});
