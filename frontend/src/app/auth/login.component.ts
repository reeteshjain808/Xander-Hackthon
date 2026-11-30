import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { AbstractControl, FormBuilder, ReactiveFormsModule, ValidationErrors, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatTooltipModule } from '@angular/material/tooltip';
import { ActivatedRoute, Router } from '@angular/router';
import { finalize } from 'rxjs';
import { AuthConfig, AuthService, loginErrorMessage } from '../core/auth.service';

/** Accepts an email address, or a user name of letters, digits, dot, dash and underscore. */
export function emailOrUserName(control: AbstractControl): ValidationErrors | null {
  const v = String(control.value ?? '').trim();
  if (!v) return null;
  if (v.includes('@')) return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v) ? null : { emailOrUserName: true };
  return /^[A-Za-z0-9._-]{3,100}$/.test(v) ? null : { emailOrUserName: true };
}

const INSIGHTS = [
  { icon: 'insights', text: 'Compliance trends are ready for analysis.' },
  { icon: 'summarize', text: 'Your insurance reports are available.' },
  { icon: 'radar', text: 'AI-powered insights help identify emerging risks.' },
  { icon: 'event_upcoming', text: 'Certificates nearing expiry are flagged automatically.' },
];

@Component({
  selector: 'app-login',
  imports: [ReactiveFormsModule, MatFormFieldModule, MatInputModule, MatIconModule, MatButtonModule, MatCheckboxModule, MatProgressSpinnerModule, MatTooltipModule],
  templateUrl: './login.component.html',
  styleUrl: './login.component.scss',
})
export class LoginComponent implements OnInit {
  private readonly fb = inject(FormBuilder);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);

  readonly form = this.fb.nonNullable.group({
    userNameOrEmail: ['', [Validators.required, emailOrUserName]],
    password: ['', [Validators.required]],
    rememberMe: [false],
  });

  readonly showPassword = signal(false);
  readonly submitting = signal(false);
  readonly error = signal<string | null>(null);
  readonly notice = signal<string | null>(null);
  readonly capsLock = signal(false);
  readonly view = signal<'signin' | 'forgot'>('signin');
  readonly config = signal<AuthConfig | null>(null);
  readonly insightIndex = signal(0);
  readonly insight = computed(() => INSIGHTS[this.insightIndex() % INSIGHTS.length]);
  readonly year = new Date().getFullYear();
  readonly adminEmail = computed(() => this.config()?.adminContactEmail ?? null);
  readonly reducedMotion = typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  ngOnInit(): void {
    const reason = this.route.snapshot.queryParamMap.get('reason');
    if (reason === 'expired') this.notice.set('Your session has ended. Please sign in again.');
    if (reason === 'signedout') this.notice.set('You have signed out securely.');
    this.auth.config().subscribe({ next: (c) => this.config.set(c), error: () => this.config.set(null) });

    if (!this.reducedMotion) {
      const id = setInterval(() => this.insightIndex.update((i) => i + 1), 4500);
      this.destroyRef.onDestroy(() => clearInterval(id));
    }
  }

  fieldError(name: 'userNameOrEmail' | 'password'): string | null {
    const c = this.form.controls[name];
    if (!c.touched || !c.errors) return null;
    if (c.errors['required']) return name === 'password' ? 'Enter your password.' : 'Enter your email or user name.';
    if (c.errors['emailOrUserName']) return 'Enter a valid email address or user name.';
    return null;
  }

  onPasswordKey(event: KeyboardEvent): void {
    this.capsLock.set(typeof event.getModifierState === 'function' && event.getModifierState('CapsLock'));
  }

  submit(): void {
    this.error.set(null);
    this.notice.set(null);
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const value = this.form.getRawValue();
    this.submitting.set(true);
    this.auth.login({ userNameOrEmail: value.userNameOrEmail.trim(), password: value.password, rememberMe: value.rememberMe })
      .pipe(finalize(() => this.submitting.set(false)))
      .subscribe({
        next: () => this.router.navigateByUrl(this.safeReturnUrl()),
        error: (e) => {
          this.error.set(loginErrorMessage(e));
          this.form.controls.password.reset('');
        },
      });
  }

  /** Only same-app relative URLs are accepted as a return target (no open redirects). */
  private safeReturnUrl(): string {
    const url = this.route.snapshot.queryParamMap.get('returnUrl') ?? '';
    return url.startsWith('/') && !url.startsWith('//') && !url.startsWith('/login') ? url : '/dashboard';
  }

  adminMailto(subject: string): string | null {
    const email = this.adminEmail();
    if (!email) return null;
    const login = this.form.controls.userNameOrEmail.value.trim();
    const body = login ? `Account: ${login}\n\n` : '';
    return `mailto:${email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  }
}
