import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { SaveContractorButton, useSavedContractors } from '../homeowner/SavedContractors.jsx';
import { Pagination } from '../shared/DashboardUI.jsx';
import { navigateTo } from '../shared/navigation.js';
import { PAYMENT_WORDING } from '../shared/paymentWording.js';
import { SignInProvider, useSignIn } from '../shared/SignInPopup.jsx';
import { useI18n } from '../shared/i18n/I18nContext.jsx';
import PublicReviews from './PublicReviews.jsx';

const LOGO_URL = '/logo.svg';

const NAV_ITEMS = [
  { key: 'nav.home', to: '/' },
  { key: 'nav.projectsMilestones', to: '/#how-it-works' },
  { key: 'nav.sitePhotoProof', to: '/#proof' },
  { key: 'nav.verifiedContractors', to: '/contractors' },
  { key: 'nav.homeownerWorkspace', to: '/homeowner', requiresAuth: true },
  { key: 'nav.contractorWorkspace', to: '/contractor', requiresAuth: true },
];

function Icon({ name, className = 'text-[20px]' }) {
  return <span aria-hidden="true" data-icon={name} className={`cc-material ${className}`} />;
}

function Link({ to, children, className, onClick, requiresAuth = false, ...rest }) {
  const { requireAuth } = useSignIn();

  function handle(event) {
    if (onClick) onClick(event);
    if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
    if (to.startsWith('/')) {
      event.preventDefault();
      if (requiresAuth) {
        requireAuth({ to });
        return;
      }
      navigateTo(to);
    }
  }

  return (
    <a
      data-cc-auth-target={requiresAuth ? to : undefined}
      href={to}
      className={className}
      onClick={handle}
      {...rest}
    >
      {children}
    </a>
  );
}

function asList(value) {
  return Array.isArray(value) ? value.filter(Boolean) : [];
}

function money(value) {
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount <= 0) return '';
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(amount);
}

function packageAmount(pkg, fallback = 'Amount not listed') {
  const amount = money(pkg?.amount);
  if (!amount) return fallback;
  return pkg?.priceBasis ? `${amount} ${pkg.priceBasis}` : amount;
}

function packageRange(packages) {
  const amounts = asList(packages)
    .map((pkg) => Number(pkg.amount))
    .filter((value) => Number.isFinite(value) && value > 0);
  if (amounts.length === 0) return '';
  const low = money(Math.min(...amounts));
  const high = money(Math.max(...amounts));
  return low === high ? low : `${low} - ${high}`;
}

function titleCase(value) {
  const text = String(value || '');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function EmptyState({ children }) {
  return (
    <div className="rounded-xl border border-dashed border-outline-variant bg-surface-container-low px-space-md py-space-xl text-center text-body-md text-on-surface-variant">
      {children}
    </div>
  );
}

function ErrorNotice({ error }) {
  if (!error) return null;
  return (
    <div className="mb-space-md rounded-xl border border-error/30 bg-error-container px-space-md py-space-sm text-body-md text-on-error-container">
      {error}
    </div>
  );
}

function PublicHeader({ path }) {
  const { requireAuth } = useSignIn();
  const { t, lang, setLang, languages } = useI18n();
  const active = path === '/'
    ? 'home'
    : path.startsWith('/contractors')
      ? 'verified-contractors'
      : path.startsWith('/homeowner')
        ? 'homeowner'
        : '';

  return (
    <header className="fixed top-0 z-50 w-full bg-secondary text-on-secondary shadow-[0_2px_12px_rgba(30,107,79,0.18)]">
      <div className="flex min-h-20 w-full items-center justify-between gap-space-sm px-space-md py-space-xs lg:px-space-xl">
        <div className="flex min-w-0 items-center gap-space-md lg:gap-space-lg">
          <div className="flex min-w-0 items-center gap-space-sm">
            <img alt="Continuous Craft Logo" className="h-8 w-auto shrink-0 object-contain" src={LOGO_URL} />
            <div className="flex min-w-0 flex-col">
              <span className="truncate font-headline-sm text-headline-sm tracking-tight text-on-secondary">{t('header.brand')}</span>
              <span className="hidden items-center gap-space-xs text-label-subscript text-secondary-fixed sm:flex">
                <Icon name="verified_user" className="shrink-0 text-[14px]" />
                <span className="truncate">{t('header.tagline')}</span>
              </span>
            </div>
          </div>
          <nav className="ml-space-xs hidden min-w-0 items-center gap-space-xs xl:flex" aria-label="Primary">
            {NAV_ITEMS.map((item) => {
              const key = item.to === '/'
                ? 'home'
                : item.to.startsWith('/contractors')
                  ? 'verified-contractors'
                  : item.to.startsWith('/homeowner')
                    ? 'homeowner'
                    : '';
              const isActive = key && active === key;
              return (
                <Link
                  key={item.key}
                  to={item.to}
                  aria-current={isActive ? 'page' : undefined}
                  className={
                    isActive
                      ? 'whitespace-nowrap rounded-lg bg-secondary-container px-space-sm py-space-xs font-body-md-medium text-on-secondary-container shadow-sm'
                      : 'whitespace-nowrap px-space-sm py-space-xs text-body-md text-secondary-fixed transition-colors hover:text-on-secondary'
                  }
                  requiresAuth={item.requiresAuth}
                >
                  {t(item.key)}
                </Link>
              );
            })}
          </nav>
        </div>
        <div className="flex shrink-0 items-center gap-space-sm lg:gap-space-md">
          <div
            className="flex items-center gap-1 rounded-lg bg-on-secondary-fixed-variant px-space-xs py-1 font-label-md text-label-md text-secondary-fixed sm:px-space-sm"
            data-cc-language-switch=""
            role="group"
            aria-label={t('header.langSwitcher')}
          >
            {languages.map((option, index) => {
              const activeLang = option.code === lang;
              return (
                <span key={option.code} className="flex items-center gap-1">
                  <button
                    type="button"
                    aria-pressed={activeLang}
                    aria-label={option.name}
                    onClick={() => setLang(option.code)}
                    className={
                      activeLang
                        ? 'min-h-8 rounded px-1.5 py-0.5 font-semibold text-on-secondary underline underline-offset-2'
                        : 'min-h-8 rounded px-1.5 py-0.5 text-secondary-fixed/80 transition-colors hover:text-on-secondary focus-visible:text-on-secondary'
                    }
                  >
                    {option.label}
                  </button>
                  {index < languages.length - 1 ? <span aria-hidden="true" className="opacity-40">|</span> : null}
                </span>
              );
            })}
          </div>
          <div className="hidden items-center gap-space-xs rounded-full bg-primary-container px-space-sm py-space-xs font-label-md text-label-md text-on-primary-container 2xl:flex">
            <Icon name="verified_user" className="shrink-0 text-[16px]" />
            <span className="whitespace-nowrap">{t('header.badge')}</span>
          </div>
          <button
            aria-label={t('header.account')}
            className="flex min-h-11 min-w-11 items-center justify-center rounded-full p-space-xs text-secondary-fixed transition-colors hover:text-on-secondary"
            onClick={() => requireAuth()}
            type="button"
          >
            <Icon name="account_circle" className="text-[24px]" />
          </button>
        </div>
      </div>
    </header>
  );
}

function PublicFooter() {
  const { t } = useI18n();
  return (
    <footer className="mt-space-xl w-full bg-surface-container-high py-space-xl">
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-space-md px-space-md text-center md:flex-row md:items-center md:justify-between md:px-space-xl md:text-left">
        <div className="flex items-center justify-center gap-space-sm md:justify-start">
          <Icon name="shield_with_house" className="text-[24px] text-secondary" />
          <p className="text-body-md text-on-surface-variant">
            <strong className="font-body-md-medium text-on-surface">{t('header.brand')}</strong> • {t('footer.brandLine')}
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-space-md font-label-md text-label-md text-on-surface-variant">
          <span className="flex items-center gap-space-xs">
            <span className="h-2 w-2 rounded-full bg-secondary" />
            {t('footer.approvedOnly')}
          </span>
          <Link className="hover:text-secondary" requiresAuth to="/homeowner">
            {t('footer.homeownerWorkspace')}
          </Link>
          <Link className="hover:text-secondary" requiresAuth to="/admin">
            {t('footer.admin')}
          </Link>
          <Link className="hover:text-secondary" requiresAuth to="/contractor">
            {t('footer.contractor')}
          </Link>
        </div>
      </div>
    </footer>
  );
}

function PublicShell({ path, children }) {
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [path]);

  return (
    <div className="min-h-screen bg-surface">
      <PublicHeader path={path} />
      <main className="min-h-[calc(100vh-80px)] w-full bg-surface pt-20">{children}</main>
      <PublicFooter />
    </div>
  );
}

function SectionHeading({ eyebrow, title, description, action }) {
  return (
    <div className="mb-space-xl flex flex-col gap-space-md md:flex-row md:items-end md:justify-between">
      <div className="max-w-2xl">
        {eyebrow ? (
          <div className="mb-1 flex items-center gap-space-xs text-secondary">
            <Icon name="verified" className="text-[20px]" />
            <span className="text-label-md uppercase tracking-wide">{eyebrow}</span>
          </div>
        ) : null}
        <h2 className="font-headline-lg text-headline-lg text-on-surface">{title}</h2>
        {description ? <p className="mt-1 text-body-md text-on-surface-variant">{description}</p> : null}
      </div>
      {action}
    </div>
  );
}

const EMPTY_DIRECTORY_META = {
  page: 1,
  pageSize: 12,
  total: 0,
  totalPages: 1,
  facets: { areas: [], specialities: [] },
};

async function loadContractorsWithDetails(filters = {}) {
  const params = new URLSearchParams();
  if (filters.query) params.set('q', filters.query);
  if (filters.area && filters.area !== 'all') params.set('area', filters.area);
  if (filters.speciality && filters.speciality !== 'all') params.set('speciality', filters.speciality);
  if (filters.packageLevel && filters.packageLevel !== 'all') params.set('packageLevel', filters.packageLevel);
  if (filters.verificationLevel && filters.verificationLevel !== 'all') {
    params.set('verificationLevel', filters.verificationLevel);
  }
  if (filters.page) params.set('page', String(filters.page));
  if (filters.pageSize) params.set('pageSize', String(filters.pageSize));
  const query = params.toString();

  const data = await api(`/public/contractors${query ? `?${query}` : ''}`);
  const items = asList(data.contractors).map((contractor) => ({
    ...contractor,
    packages: asList(contractor.packages),
    photos: asList(contractor.photos),
  }));

  return {
    items,
    page: Number(data.page) || 1,
    pageSize: Number(data.pageSize) || items.length,
    total: Number.isFinite(Number(data.total)) ? Number(data.total) : items.length,
    totalPages: Number(data.totalPages) || 1,
    facets: {
      areas: asList(data.facets?.areas),
      specialities: asList(data.facets?.specialities),
    },
  };
}

function useContractorsWithDetails(filters = {}) {
  const filterKey = JSON.stringify(filters);
  const [state, setState] = useState({
    items: [],
    meta: EMPTY_DIRECTORY_META,
    loading: true,
    error: '',
  });

  useEffect(() => {
    let active = true;
    setState((current) => ({ ...current, loading: true, error: '' }));
    loadContractorsWithDetails(filters)
      .then((result) => {
        if (!active) return;
        setState({ items: result.items, meta: result, loading: false, error: '' });
      })
      .catch((err) => {
        if (!active) return;
        setState({ items: [], meta: EMPTY_DIRECTORY_META, loading: false, error: err.message });
      });
    return () => {
      active = false;
    };
    // filterKey captures every serialisable filter change; the object identity
    // itself changes on each render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filterKey]);

  return state;
}

function ContractorPreviewCard({ contractor }) {
  const { t } = useI18n();
  const cover = contractor.photos.find((photo) => photo.kind === 'portfolio') || contractor.photos[0];
  const featuredPackage =
    contractor.packages.find((pkg) => pkg.level === 'standard') || contractor.packages[0] || null;
  const areas = asList(contractor.areasServed);
  const specialities = asList(contractor.specialities);

  return (
    <article className="flex flex-col justify-between overflow-hidden rounded-xl bg-surface-container-lowest shadow-md transition-all duration-200 hover:shadow-lg">
      <div>
        <div className="relative h-48 w-full overflow-hidden">
          {cover?.url ? (
            <img alt={cover.caption || `${contractor.businessName} work`} className="h-full w-full object-cover" src={cover.url} />
          ) : (
            <div className="flex h-full w-full items-center justify-center gap-space-xs bg-surface-container text-body-md text-on-surface-variant">
              <Icon name="photo_camera" className="text-[22px] text-secondary" />
              {t('contractor.noPhotos')}
            </div>
          )}
          <div className="absolute left-3 top-3 flex items-center gap-1 rounded-full bg-secondary px-space-xs py-0.5 font-label-subscript text-on-secondary">
            <Icon name="shield" className="text-[14px]" />
            {t('contractor.approved')}
          </div>
          {Number(contractor.yearsWorking) > 0 ? (
            <div className="absolute right-3 top-3 rounded-md bg-surface/90 px-space-xs py-0.5 font-label-subscript font-bold text-on-surface backdrop-blur-sm">
              {contractor.yearsWorking} {t('contractor.yearsShort')}
            </div>
          ) : null}
        </div>
        <div className="p-space-md">
          <h3 className="font-headline-sm text-headline-sm text-on-surface">{contractor.businessName}</h3>
          <p className="mt-0.5 font-body-md-medium text-secondary">
            {areas.length > 0 ? areas.join(' • ') : t('contractor.noAreas')}
          </p>
          <div className="mt-space-sm flex flex-wrap gap-1.5">
            {specialities.length > 0 ? (
              specialities.slice(0, 3).map((item) => (
                <span
                  key={item}
                  className="rounded-md bg-surface-container px-space-xs py-0.5 font-label-subscript text-on-surface-variant"
                >
                  {item}
                </span>
              ))
            ) : (
              <span className="rounded-md bg-surface-container px-space-xs py-0.5 font-label-subscript text-on-surface-variant">
                {t('contractor.noSpecialities')}
              </span>
            )}
          </div>
          <div className="mt-space-md flex items-baseline justify-between border-t border-outline-variant pt-space-xs">
            <span className="font-label-subscript text-on-surface-variant">{t('contractor.packages')}</span>
            <span className="text-right font-body-lg-medium font-bold text-on-surface">
              {featuredPackage ? packageAmount(featuredPackage, t('contractor.amountNotListed')) : t('contractor.noPackages')}
            </span>
          </div>
        </div>
      </div>
      <div className="p-space-md pt-0">
        <Link
          className="flex h-11 w-full items-center justify-center gap-1 rounded-lg bg-surface-container font-label-md text-secondary transition-colors hover:bg-secondary hover:text-on-secondary"
          to={`/contractors/${contractor.id}`}
        >
          <span>{t('contractor.viewProfile')}</span>
          <Icon name="visibility" className="text-[16px]" />
        </Link>
      </div>
    </article>
  );
}

function HomePage() {
  const { t } = useI18n();
  const { items, loading, error } = useContractorsWithDetails();
  const preview = items.slice(0, 3);

  return (
    <>
      <section className="relative w-full overflow-hidden bg-surface py-space-xl lg:py-24">
        <div className="pointer-events-none absolute -right-1/4 top-[-8rem] h-96 w-96 rounded-full bg-secondary/5 blur-3xl" />
        <div className="pointer-events-none absolute -left-20 top-1/2 h-80 w-80 rounded-full bg-primary-container/10 blur-3xl" />
        <div className="relative mx-auto w-full max-w-7xl px-space-md lg:px-space-xl">
          <div className="grid grid-cols-1 items-center gap-space-xl lg:grid-cols-12 lg:gap-gutter-desktop">
            <div className="flex flex-col items-start lg:col-span-7">
              <div className="mb-space-lg inline-flex items-center gap-space-xs rounded-full bg-secondary-container/50 px-space-sm py-1 text-on-secondary-container shadow-sm">
                <span className="h-2 w-2 animate-pulse rounded-full bg-secondary" />
                <span className="font-label-md font-semibold uppercase tracking-wide">{t('home.badge')}</span>
              </div>
              <h1 className="max-w-2xl font-display-lg text-display-lg tracking-tight text-on-surface">
                {t('home.title')}
              </h1>
              <p className="mt-space-md max-w-xl font-body-lg leading-relaxed text-on-surface-variant">
                {t('home.subtitle')}
              </p>
              <div className="mt-space-xl flex w-full flex-col items-stretch gap-space-md sm:w-auto sm:flex-row sm:items-center">
                <Link
                  className="inline-flex h-12 items-center justify-center rounded-xl bg-primary-container px-space-lg text-center font-label-lg text-on-primary-container shadow-md transition-all duration-200 hover:bg-primary-container/90 active:scale-[0.98]"
                  to="/contractors"
                >
                  {t('home.cta.findContractor')}
                </Link>
                <Link
                  className="inline-flex h-12 items-center justify-center rounded-xl bg-surface-container px-space-lg text-center font-label-lg text-secondary shadow-sm transition-all duration-200 hover:bg-surface-container-high active:scale-[0.98]"
                  requiresAuth
                  to="/homeowner"
                >
                  {t('home.cta.freeQuoteCheck')}
                </Link>
              </div>
              <div className="mt-space-lg flex items-center gap-space-xs text-on-surface-variant">
                <Icon name="verified_user" className="text-[18px] text-secondary" />
                <p className="font-label-md">{t('home.trustLine')}</p>
              </div>
            </div>

            <div className="relative lg:col-span-5">
              <div className="relative overflow-hidden rounded-xl bg-surface-container-lowest p-space-lg shadow-xl">
                <div className="-mx-space-lg -mt-space-lg flex items-center justify-between bg-surface-container-low p-space-md">
                  <div className="flex items-center gap-space-xs">
                    <Icon name="account_balance_wallet" className="text-[20px] text-secondary" />
                    <span className="font-label-lg text-on-surface">{t('home.plan.title')}</span>
                  </div>
                  <span className="rounded-full bg-secondary/10 px-space-xs py-0.5 font-label-subscript font-semibold text-secondary">
                    {t('home.plan.stageByStage')}
                  </span>
                </div>
                <div id="proof" className="mt-space-md space-y-space-sm">
                  <div className="flex items-start gap-space-sm rounded-xl bg-surface-container-low p-space-sm">
                    <Icon name="person_search" className="mt-0.5 text-[20px] text-secondary" />
                    <div>
                      <p className="font-body-md-medium text-on-surface">{t('home.plan.step1.title')}</p>
                      <p className="font-label-subscript text-on-surface-variant">{t('home.plan.step1.text')}</p>
                    </div>
                  </div>
                  <div className="flex items-start gap-space-sm rounded-xl bg-surface-container-low p-space-sm">
                    <Icon name="fact_check" className="mt-0.5 text-[20px] text-secondary" />
                    <div>
                      <p className="font-body-md-medium text-on-surface">{t('home.plan.step2.title')}</p>
                      <p className="font-label-subscript text-on-surface-variant">{t('home.plan.step2.text')}</p>
                    </div>
                  </div>
                  <div className="flex items-start gap-space-sm rounded-xl bg-primary-container/20 p-space-sm">
                    <Icon name="payments" className="mt-0.5 text-[20px] text-on-primary-container" />
                    <div>
                      <p className="font-body-md-medium text-on-surface">{t('home.plan.step3.title')}</p>
                      <p className="font-label-subscript text-on-surface-variant">{t('home.plan.step3.text')}</p>
                    </div>
                  </div>
                </div>
                <div className="mt-space-md flex items-center justify-between border-t border-outline-variant pt-space-sm">
                  <div className="flex flex-col">
                    <span className="font-label-subscript text-on-surface-variant">{t('home.why.noteLabel')}</span>
                    <span className="font-body-md-medium text-on-surface">{t('home.plan.step4.title')}</span>
                    <span className="font-label-subscript text-on-surface-variant">{t('home.plan.step4.text')}</span>
                  </div>
                  <span className="rounded-lg bg-secondary px-space-md py-space-xs font-label-md text-on-secondary">
                    {t('home.plan.stageByStage')}
                  </span>
                </div>
                <p className="mt-space-sm border-t border-outline-variant pt-space-xs text-center font-label-subscript text-on-surface-variant">
                  {t('home.plan.footer')}
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="w-full bg-secondary py-space-lg text-on-secondary shadow-md">
        <div className="mx-auto grid w-full max-w-7xl grid-cols-2 gap-space-md px-space-md lg:grid-cols-4 lg:gap-gutter-desktop lg:px-space-xl">
          {[
            { icon: 'verified_user', title: t('home.why.item1.title'), text: t('home.why.item1.text') },
            { icon: 'payments', title: t('home.why.item4.title'), text: t('home.why.item4.text') },
            { icon: 'photo_camera', title: t('home.why.item2.title'), text: t('home.why.item2.text') },
            { icon: 'fact_check', title: t('home.plan.stageByStage'), text: t('home.plan.step4.title') },
          ].map((item) => (
            <div className="flex flex-col items-center p-space-sm text-center" key={item.icon}>
              <Icon className="text-[24px] text-primary-container" name={item.icon} />
              <span className="mt-1 font-label-md text-on-secondary">{item.title}</span>
              <span className="mt-1 font-label-subscript text-on-secondary">{item.text}</span>
            </div>
          ))}
        </div>
      </section>

      <section className="w-full bg-surface-container-low py-space-xl lg:py-24" id="how-it-works-detail">
        <div className="mx-auto w-full max-w-7xl px-space-md lg:px-space-xl">
          <div className="max-w-2xl">
            <span className="font-label-md uppercase tracking-wider text-secondary">{t('home.how.eyebrow')}</span>
            <h2 className="mt-1 font-headline-lg text-headline-lg text-on-surface">{t('home.how.title')}</h2>
            <p className="mt-2 text-body-md text-on-surface-variant">
              {t('home.how.subtitle')}
            </p>
          </div>
          <div className="mt-space-xl grid grid-cols-1 gap-space-lg md:grid-cols-3 lg:gap-gutter-desktop">
            {[
              {
                icon: 'person_search',
                stage: t('home.how.stage1'),
                title: `1. ${t('home.how.step1.title')}`,
                text: t('home.how.step1.text'),
                label: t('directory.filters'),
                value: t('home.why.item1.text'),
              },
              {
                icon: 'assignment',
                stage: t('home.how.stage2'),
                title: `2. ${t('home.how.step2.title')}`,
                text: t('home.how.step2.text'),
                label: t('home.why.item3.title'),
                value: t('home.plan.step2.text'),
              },
              {
                icon: 'payments',
                stage: t('home.how.stage3'),
                title: `3. ${t('home.how.step3.title')}`,
                text: t('home.how.step3.text'),
                label: t('home.why.item4.title'),
                value: t('home.why.item4.text'),
              },
            ].map((step, index) => (
              <div
                className="flex flex-col justify-between rounded-xl bg-surface p-space-lg shadow-sm transition-transform duration-200 hover:-translate-y-1"
                key={step.title}
              >
                <div>
                  <div
                    className={`mb-space-lg flex h-12 w-12 items-center justify-center rounded-xl ${
                      index === 2 ? 'bg-primary-container/20 text-on-primary-container' : 'bg-secondary/10 text-secondary'
                    }`}
                  >
                    <Icon className="text-[28px]" name={step.icon} />
                  </div>
                  <span className="font-label-subscript font-bold uppercase tracking-wider text-secondary">{step.stage}</span>
                  <h3 className="mt-1 font-headline-sm text-on-surface">{step.title}</h3>
                  <p className="mt-space-sm text-body-md leading-relaxed text-on-surface-variant">{step.text}</p>
                </div>
                <div className="-mx-space-lg -mb-space-lg mt-space-lg flex items-center justify-between rounded-b-xl bg-surface-container-low p-space-md">
                  <span className="font-label-subscript text-on-surface-variant">{step.label}</span>
                  <span className="font-label-md font-semibold text-secondary">{step.value}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="w-full bg-surface py-space-xl lg:py-24" id="contractors">
        <div className="mx-auto w-full max-w-7xl px-space-md lg:px-space-xl">
          <SectionHeading
            eyebrow={t('home.profiles.eyebrow')}
            title={t('home.profiles.title')}
            description={t('home.profiles.subtitle')}
            action={
              <Link
                className="hidden items-center gap-space-xs font-label-lg text-secondary hover:underline md:inline-flex"
                to="/contractors"
              >
                <span>{t('home.profiles.viewAll')}</span>
                <Icon className="text-[18px]" name="arrow_forward" />
              </Link>
            }
          />
          <ErrorNotice error={error} />
          {loading ? (
            <p className="text-body-md text-on-surface-variant">{t('common.loading')}</p>
          ) : preview.length === 0 ? (
            <EmptyState>{t('directory.noMatch')}</EmptyState>
          ) : (
            <div className="grid grid-cols-1 gap-space-lg md:grid-cols-2 lg:grid-cols-3">
              {preview.map((contractor) => (
                <ContractorPreviewCard contractor={contractor} key={contractor.id} />
              ))}
            </div>
          )}
          <div className="mt-space-lg text-center md:hidden">
            <Link className="inline-flex items-center gap-space-xs font-label-lg text-secondary" to="/contractors">
              <span>{t('home.profiles.viewAllMobile')}</span>
              <Icon className="text-[18px]" name="arrow_forward" />
            </Link>
          </div>
        </div>
      </section>

      <section className="w-full bg-surface-container-high py-space-xl">
        <div className="mx-auto w-full max-w-5xl px-space-md lg:px-space-xl">
          <div className="flex flex-col items-center justify-between gap-space-lg rounded-xl bg-surface p-space-lg shadow-lg md:flex-row md:p-space-xl">
            <div className="max-w-md">
              <span className="font-label-subscript uppercase tracking-wider text-secondary">{t('home.profiles.eyebrow')}</span>
              <h3 className="mt-1 font-headline-md text-on-surface">{t('home.midCta.title')}</h3>
              <p className="mt-2 text-body-md text-on-surface-variant">
                {t('home.midCta.subtitle')}
              </p>
            </div>
            <div className="flex w-full flex-col gap-space-sm sm:flex-row md:w-auto">
              {[
                { icon: 'person_search', label: t('home.cta.findContractor') },
                { icon: 'inventory_2', label: t('contractor.packages') },
                { icon: 'photo_camera', label: t('nav.sitePhotoProof') },
              ].map((item) => (
                <Link
                  className="flex h-11 items-center justify-center gap-space-xs rounded-xl bg-surface-container px-space-md font-label-md text-secondary transition-colors hover:bg-secondary-container"
                  key={item.icon}
                  to="/contractors"
                >
                  <Icon className="text-[18px]" name={item.icon} />
                  {item.label}
                </Link>
              ))}
            </div>
          </div>
        </div>
      </section>
    </>
  );
}

function ContractorListCard({ contractor, savedIds = [], onToggleSave, saving = false }) {
  const { t } = useI18n();
  const cover = contractor.photos.find((photo) => photo.kind === 'portfolio') || contractor.photos[0];
  const areas = asList(contractor.areasServed);
  const specialities = asList(contractor.specialities);
  const range = packageRange(contractor.packages);

  return (
    <article className="relative flex flex-col gap-space-md overflow-hidden rounded-xl bg-surface-container-lowest p-space-md shadow-sm transition-all hover:shadow-md lg:p-space-lg">
      <div className="absolute bottom-0 left-0 top-0 w-1.5 bg-secondary" />
      <div className="flex flex-col justify-between gap-space-sm sm:flex-row sm:items-start">
        <div className="flex items-start gap-space-md">
          <div className="relative h-16 w-16 shrink-0 overflow-hidden rounded-xl bg-surface-container-highest sm:h-20 sm:w-20">
            {cover?.url ? (
              <img alt={cover.caption || contractor.businessName} className="h-full w-full object-cover" src={cover.url} />
            ) : (
              <div className="flex h-full w-full items-center justify-center text-on-surface-variant">
                <Icon name="photo_camera" className="text-[24px]" />
              </div>
            )}
            <span className="absolute bottom-1 right-1 flex items-center justify-center rounded-full bg-secondary p-0.5 text-on-secondary">
              <Icon name="verified" className="text-[14px]" />
            </span>
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-space-xs">
              <h3 className="font-headline-md tracking-tight text-on-surface">{contractor.businessName}</h3>
              <span className="flex items-center gap-1 rounded-full bg-secondary-fixed px-2 py-0.5 font-label-md text-on-secondary-fixed">
                <Icon name="shield" className="text-[14px]" />
                {t('contractor.verifiedProfile')}
              </span>
            </div>
            <p className="font-body-md-medium text-secondary">
              {areas.length > 0 ? areas.join(' • ') : t('contractor.noAreas')}
              {Number(contractor.yearsWorking) > 0 ? ` • ${contractor.yearsWorking} ${t('contractor.yearsExperience')}` : ''}
            </p>
            <div className="mt-1 flex flex-wrap items-center gap-space-xs font-label-subscript text-on-surface-variant">
              {specialities.length > 0 ? (
                specialities.slice(0, 3).map((item) => (
                  <span className="rounded bg-surface-container-high px-1.5 py-0.5" key={item}>
                    {item}
                  </span>
                ))
              ) : (
                <span>{t('contractor.noSpecialities')}</span>
              )}
            </div>
          </div>
        </div>
      </div>

      {contractor.photos.length > 0 ? (
        <div className="grid grid-cols-3 gap-space-sm">
          {contractor.photos.slice(0, 3).map((photo) => (
            <div className="relative h-24 overflow-hidden rounded-lg bg-surface-container sm:h-28" key={photo.id}>
              <img alt={photo.caption || t('home.why.item2.title')} className="h-full w-full object-cover" src={photo.url} />
              <span className="absolute bottom-1 left-1 rounded bg-inverse-surface/80 px-1.5 py-0.5 font-label-subscript text-inverse-on-surface">
                {titleCase(photo.kind || t('contractor.photos'))}
              </span>
            </div>
          ))}
        </div>
      ) : (
        <EmptyState>{t('contractor.noPhotos')}</EmptyState>
      )}

      <div className="flex flex-col justify-between gap-space-xs rounded-lg bg-surface-container-lowest p-space-sm sm:flex-row sm:items-center">
        <div className="flex flex-col">
          <span className="font-label-subscript text-on-surface-variant">{t('contractor.packages')}</span>
          <span className="font-headline-sm text-secondary">{range || t('contractor.noPackages')}</span>
        </div>
        <Link
          className="flex min-h-11 items-center justify-center gap-space-xs rounded-lg bg-secondary px-space-md font-label-md text-on-secondary hover:opacity-95"
          to={`/contractors/${contractor.id}`}
        >
          <Icon name="visibility" className="text-[18px]" />
          {t('contractor.viewProfile')}
        </Link>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-space-xs">
        <SaveContractorButton contractorId={contractor.id} savedIds={savedIds} onToggle={onToggleSave} busy={saving} />
        <span className="font-label-subscript text-on-surface-variant">{t('home.why.item1.text')}</span>
      </div>
    </article>
  );
}

function ContractorsPage() {
  const { t } = useI18n();
  const [filters, setFilters] = useState({
    area: 'all',
    speciality: 'all',
    packageLevel: 'all',
    verificationLevel: 'all',
    query: '',
    page: 1,
  });
  const { items, meta, loading, error } = useContractorsWithDetails(filters);
  const saved = useSavedContractors();
  const { requireAuth } = useSignIn();
  const { area, speciality, packageLevel, verificationLevel, query } = filters;
  const areas = meta.facets.areas;
  const specialities = meta.facets.specialities;

  function updateFilter(patch) {
    setFilters((current) => ({ ...current, ...patch, page: 1 }));
  }

  return (
    <>
      <section className="w-full bg-surface-container-low px-space-md py-space-xl lg:px-space-xl">
        <div className="mx-auto flex max-w-7xl flex-col gap-space-lg">
          <div className="flex flex-wrap items-center justify-between gap-space-sm font-label-md text-on-surface-variant">
            <div className="flex items-center gap-space-xs">
              <span>{t('directory.title')}</span>
              <span>•</span>
              <span className="font-body-md-medium text-on-surface">{meta.total} {t('directory.approvedContractors')}</span>
            </div>
            <div className="flex items-center gap-space-sm rounded-full bg-surface-container-highest px-space-sm py-1">
              <Icon name="verified_user" className="text-[16px] text-secondary" />
              <span className="text-on-surface-variant">{t('home.why.item1.text')}</span>
            </div>
          </div>

          <div className="grid grid-cols-1 items-end gap-space-lg lg:grid-cols-12">
            <div className="flex flex-col gap-space-xs lg:col-span-8">
              <span className="font-label-lg uppercase tracking-wider text-secondary">{t('directory.approvedInfo')}</span>
              <h1 className="font-display-lg tracking-tight text-on-surface">{t('directory.pageTitle')}</h1>
              <p className="max-w-3xl font-body-lg text-on-surface-variant">
                {t('directory.pageSubtitle')}
              </p>
            </div>
            <div className="flex flex-col gap-space-sm rounded-xl bg-surface-container-lowest p-space-md shadow-sm sm:flex-row lg:col-span-4 lg:flex-col">
              <div className="flex items-center justify-between">
                <span className="font-label-md text-on-surface-variant">{t('directory.publishedProfiles')}</span>
                <span className="font-label-lg font-semibold text-secondary">{meta.total}</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-surface-container">
                <div
                  className="h-full rounded-full bg-secondary"
                  style={{ width: meta.total > 0 ? '100%' : '0%' }}
                />
              </div>
              <div className="flex items-center justify-between font-label-subscript text-on-surface-variant">
                <span>{t('directory.fromSubmissions')}</span>
                <span className="font-medium text-secondary">{t('directory.approvedVersions')}</span>
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-space-md rounded-xl bg-surface-container-lowest p-space-md shadow-sm">
            <div className="grid grid-cols-1 gap-space-sm sm:grid-cols-2 lg:grid-cols-5">
              <div className="flex flex-col gap-space-xs">
                <label className="flex items-center gap-space-xs font-label-md text-on-surface-variant" htmlFor="area-filter">
                  <Icon name="pin_drop" className="text-[16px] text-secondary" />
                  {t('directory.area')}
                </label>
                <select
                  className="h-12 w-full appearance-none rounded-lg bg-surface-container-low px-space-md font-body-md text-on-surface focus:outline-none focus:ring-2 focus:ring-secondary"
                  id="area-filter"
                  onChange={(event) => updateFilter({ area: event.target.value })}
                  value={area}
                >
                  <option value="all">{t('directory.allAreas')}</option>
                  {areas.map((value) => (
                    <option key={value} value={value}>
                      {value}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex flex-col gap-space-xs">
                <label
                  className="flex items-center gap-space-xs font-label-md text-on-surface-variant"
                  htmlFor="speciality-filter"
                >
                  <Icon name="apartment" className="text-[16px] text-secondary" />
                  {t('directory.speciality')}
                </label>
                <select
                  className="h-12 w-full appearance-none rounded-lg bg-surface-container-low px-space-md font-body-md text-on-surface focus:outline-none focus:ring-2 focus:ring-secondary"
                  id="speciality-filter"
                  onChange={(event) => updateFilter({ speciality: event.target.value })}
                  value={speciality}
                >
                  <option value="all">{t('directory.allSpecialities')}</option>
                  {specialities.map((value) => (
                    <option key={value} value={value}>
                      {value}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex flex-col gap-space-xs">
                <label className="flex items-center gap-space-xs font-label-md text-on-surface-variant" htmlFor="package-level-filter">
                  <Icon name="inventory_2" className="text-[16px] text-secondary" />
                  {t('directory.packageLevel')}
                </label>
                <select
                  className="h-12 w-full appearance-none rounded-lg bg-surface-container-low px-space-md font-body-md text-on-surface focus:outline-none focus:ring-2 focus:ring-secondary"
                  id="package-level-filter"
                  onChange={(event) => updateFilter({ packageLevel: event.target.value })}
                  value={packageLevel}
                >
                  <option value="all">{t('directory.allLevels')}</option>
                  <option value="basic">{t('directory.basic')}</option>
                  <option value="standard">{t('directory.standard')}</option>
                  <option value="premium">{t('directory.premium')}</option>
                </select>
              </div>
              <div className="flex flex-col gap-space-xs">
                <label className="flex items-center gap-space-xs font-label-md text-on-surface-variant" htmlFor="verification-level-filter">
                  <Icon name="verified_user" className="text-[16px] text-secondary" />
                  {t('directory.verification')}
                </label>
                <select
                  className="h-12 w-full appearance-none rounded-lg bg-surface-container-low px-space-md font-body-md text-on-surface focus:outline-none focus:ring-2 focus:ring-secondary"
                  id="verification-level-filter"
                  onChange={(event) => updateFilter({ verificationLevel: event.target.value })}
                  value={verificationLevel}
                >
                  <option value="all">{t('directory.anyVerification')}</option>
                  <option value="1">{t('directory.level1Plus')}</option>
                  <option value="2">{t('directory.level2Plus')}</option>
                  <option value="3">{t('directory.level3Only')}</option>
                </select>
              </div>
              <div className="flex flex-col gap-space-xs">
                <label className="flex items-center gap-space-xs font-label-md text-on-surface-variant" htmlFor="contractor-search">
                  <Icon name="search" className="text-[16px] text-secondary" />
                  {t('directory.contractorName')}
                </label>
                <input
                  className="h-12 w-full rounded-lg bg-surface-container-low px-space-md font-body-md text-on-surface placeholder:text-outline focus:outline-none focus:ring-2 focus:ring-secondary"
                  id="contractor-search"
                  onChange={(event) => updateFilter({ query: event.target.value })}
                  placeholder={t('directory.searchPlaceholder')}
                  type="search"
                  value={query}
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-space-sm pt-space-xs">
              <span className="font-label-md text-on-surface-variant">{t('directory.filters')}:</span>
              <span className="flex items-center gap-space-xs rounded-full bg-secondary-fixed px-space-sm py-1.5 font-label-md text-on-secondary-fixed">
                <Icon name="verified_user" className="text-[16px]" />
                {t('contractor.verifiedProfile')}
              </span>
              <span className="flex items-center gap-space-xs rounded-full bg-secondary px-space-sm py-1.5 font-label-md text-on-secondary shadow-sm">
                <Icon name="inventory_2" className="text-[16px]" />
                {t('contractor.packages')}
              </span>
              <span className="flex items-center gap-space-xs rounded-full bg-surface-container-high px-space-sm py-1.5 font-label-md text-on-surface">
                <Icon name="photo_camera" className="text-[16px]" />
                {t('nav.sitePhotoProof')}
              </span>
              <span aria-live="polite" className="ml-auto font-label-subscript text-on-surface-variant">
                {t('directory.showing')} <strong className="text-on-surface">{items.length}</strong> {t('directory.of')}{' '}
                <strong className="text-on-surface">{meta.total}</strong> {t('directory.approvedContractors')}
              </span>
            </div>
          </div>
        </div>
      </section>

      <section className="w-full px-space-md py-space-xl lg:px-space-xl">
        <div className="mx-auto grid w-full max-w-7xl grid-cols-1 gap-space-xl lg:grid-cols-12">
          <div className="flex flex-col gap-space-lg lg:col-span-8">
            <div className="flex items-center gap-space-xs">
              <span className="h-2.5 w-2.5 rounded-full bg-secondary" />
              <h2 className="font-headline-md text-on-surface">{t('directory.title')}</h2>
            </div>
            <ErrorNotice error={error} />
            <ErrorNotice error={saved.error} />
            {loading ? (
              <p className="text-body-md text-on-surface-variant">{t('common.loading')}</p>
            ) : items.length === 0 ? (
              <EmptyState>{t('directory.noMatch')}</EmptyState>
            ) : (
              items.map((contractor) => (
                <ContractorListCard
                  contractor={contractor}
                  key={contractor.id}
                  savedIds={saved.ids}
                  saving={saved.busyId === String(contractor.id)}
                  onToggleSave={(contractorId) => requireAuth({ run: () => saved.toggle(contractorId) })}
                />
              ))
            )}
            {meta.total > 0 ? (
              <Pagination
                loading={loading}
                onPageChange={(nextPage) => setFilters((current) => ({ ...current, page: nextPage }))}
                pagination={{ page: meta.page, total: meta.total, totalPages: meta.totalPages }}
              />
            ) : null}
          </div>

          <aside className="flex flex-col gap-space-lg lg:col-span-4">
            <div className="flex flex-col gap-space-md rounded-xl bg-surface-container-lowest p-space-md shadow-sm">
              <div className="flex items-center gap-space-sm">
                <span className="rounded-lg bg-secondary p-2 text-on-secondary">
                  <Icon name="verified_user" className="text-[24px]" />
                </span>
                <div className="flex flex-col">
                  <span className="font-headline-sm text-on-surface">{t('directory.approvalTitle')}</span>
                  <span className="font-label-subscript font-semibold text-secondary">{t('directory.approvalSubtitle')}</span>
                </div>
              </div>
              <div className="flex flex-col gap-space-sm text-body-md text-on-surface-variant">
                {[
                  { icon: 'person_search', title: t('directory.approvalProfileTitle'), text: t('directory.approvalProfileText') },
                  { icon: 'inventory_2', title: t('directory.approvalPackagesTitle'), text: t('directory.approvalPackagesText') },
                  { icon: 'photo_camera', title: t('directory.approvalPhotosTitle'), text: t('directory.approvalPhotosText') },
                  { icon: 'payments', title: t('directory.approvalPaymentsTitle'), text: t('directory.approvalPaymentsText') },
                ].map((item) => (
                  <div className="flex items-start gap-space-xs" key={item.title}>
                    <Icon className="mt-0.5 shrink-0 text-[20px] text-secondary" name={item.icon} />
                    <div>
                      <strong className="text-on-surface">{item.title}:</strong> {item.text}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-space-sm rounded-xl bg-secondary p-space-md text-on-secondary shadow-sm">
              <div className="flex items-center gap-space-xs">
                <Icon name="support_agent" className="text-[20px] text-primary-fixed" />
                <span className="font-headline-sm">{t('directory.compareTitle')}</span>
              </div>
              <p className="text-body-md text-secondary-fixed">
                {t('directory.compareText')}
              </p>
              <Link
                className="mt-space-xs flex h-11 items-center justify-center gap-space-xs rounded-xl bg-primary-container font-label-md text-on-primary-container"
                to="/contractors"
              >
                {t('directory.reviewProfiles')}
                <Icon name="arrow_forward" className="text-[18px]" />
              </Link>
            </div>
          </aside>
        </div>
      </section>
    </>
  );
}

function PackageCard({ pkg, featured }) {
  const { t } = useI18n();
  const materials = asList(pkg.materials);
  const exclusions = asList(pkg.exclusions);

  return (
    <article
      className={`flex flex-col justify-between rounded-xl p-space-lg transition-all duration-200 ${
        featured
          ? 'relative bg-surface-container-lowest shadow-md ring-2 ring-secondary'
          : 'bg-surface-container-low'
      }`}
    >
      {featured ? (
        <div className="absolute -top-3.5 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-full bg-secondary px-space-md py-1 font-label-md uppercase tracking-wider text-on-secondary shadow-sm">
          <Icon name="thumb_up" className="text-[14px]" />
          {t('contractor.publishedPackage')}
        </div>
      ) : null}
      <div className="space-y-space-md">
        <div className="flex items-center justify-between gap-space-sm">
          <span className="font-label-md uppercase tracking-wider text-on-surface-variant">{pkg.category || t('contractor.packageFallback')}</span>
          <span className="rounded bg-surface-container px-space-xs py-0.5 font-label-subscript text-on-surface-variant">
            {pkg.level || t('contractor.notSpecified')}
          </span>
        </div>
        <div>
          <h3 className="font-headline-md text-on-surface">{pkg.name}</h3>
          <div className="mt-space-xs flex flex-wrap items-baseline gap-1">
            <span className={`font-display-lg ${featured ? 'text-secondary' : 'text-on-surface'}`}>
              {money(pkg.amount) || t('contractor.amountNotListed')}
            </span>
            {pkg.priceBasis ? <span className="text-body-md text-on-surface-variant">{pkg.priceBasis}</span> : null}
          </div>
          {pkg.warranty ? (
            <p className="mt-1 font-label-subscript text-on-surface-variant">{t('contractor.warranty')} {pkg.warranty}</p>
          ) : null}
        </div>
        <div className="space-y-space-sm pt-space-sm">
          <div className="flex flex-col gap-1">
            <span className="font-label-md text-on-surface-variant">{t('contractor.materials')}</span>
            {materials.length > 0 ? (
              materials.map((item) => (
                <span className="flex items-start gap-1.5 font-body-md-medium text-on-surface" key={item}>
                  <Icon name="check" className="shrink-0 text-[18px] text-secondary" />
                  {item}
                </span>
              ))
            ) : (
              <span className="font-body-md text-on-surface-variant">{t('contractor.noMaterials')}</span>
            )}
          </div>
          <div className="flex flex-col gap-1">
            <span className="font-label-md text-on-surface-variant">{t('contractor.exclusions')}</span>
            {exclusions.length > 0 ? (
              exclusions.map((item) => (
                <span className="flex items-start gap-1.5 font-body-md-medium text-on-surface" key={item}>
                  <Icon name="remove" className="shrink-0 text-[18px] text-outline" />
                  {item}
                </span>
              ))
            ) : (
              <span className="font-body-md text-on-surface-variant">{t('contractor.noExclusions')}</span>
            )}
          </div>
        </div>
      </div>
      <div className="mt-space-lg rounded-lg bg-secondary-container/40 p-space-sm text-center">
        <span className="flex items-center justify-center gap-1 font-label-subscript text-on-secondary-container">
          <Icon name="payments" className="text-[16px] text-secondary" />
          {PAYMENT_WORDING.publicPaymentRouteValue} · {t('contractor.stageByStage')}
        </span>
      </div>
    </article>
  );
}

function ContractorPage({ id }) {
  const { t } = useI18n();
  const [contractor, setContractor] = useState(null);
  const [packages, setPackages] = useState([]);
  const [photos, setPhotos] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const saved = useSavedContractors();
  const { requireAuth } = useSignIn();

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    Promise.all([
      api(`/public/contractors/${id}`),
      api(`/public/contractors/${id}/packages`),
      api(`/public/contractors/${id}/photos`),
    ])
      .then(([profile, pkgs, ph]) => {
        if (!active) return;
        setContractor(profile.contractor);
        setPackages(asList(pkgs.packages));
        setPhotos(asList(ph.photos));
      })
      .catch((err) => {
        if (active) setError(err.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [id]);

  if (loading) {
    return (
      <div className="mx-auto w-full max-w-7xl px-space-md py-space-xl lg:px-space-xl">
        <p className="text-body-md text-on-surface-variant">{t('contractor.loading')}</p>
      </div>
    );
  }

  if (error || !contractor) {
    return (
      <div className="mx-auto w-full max-w-7xl px-space-md py-space-xl lg:px-space-xl">
        <ErrorNotice error={error} />
        <EmptyState>{t('contractor.notFound')}</EmptyState>
      </div>
    );
  }

  const areas = asList(contractor.areasServed);
  const specialities = asList(contractor.specialities);
  const cover = photos.find((photo) => photo.kind === 'portfolio') || photos[0];
  const featuredIndex = Math.max(
    0,
    packages.findIndex((pkg) => pkg.level === 'standard')
  );

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-space-xl px-space-md py-space-lg lg:px-space-xl">
      <div className="flex flex-col justify-between gap-space-sm border-b border-surface-container-high pb-space-xs sm:flex-row sm:items-center">
        <div className="flex flex-wrap items-center gap-space-xs font-label-md text-on-surface-variant">
          <Link className="hover:text-secondary" to="/contractors">
            {t('nav.verifiedContractors')}
          </Link>
          <Icon className="text-[14px]" name="chevron_right" />
          <span className="font-label-lg text-secondary">{areas[0] || t('contractor.approved')}</span>
          <Icon className="text-[14px]" name="chevron_right" />
          <span className="text-on-surface">{contractor.businessName}</span>
        </div>
        <div className="inline-flex items-center gap-space-xs rounded-full bg-secondary-container px-space-sm py-1 font-label-md text-on-secondary-container">
          <Icon name="security" className="text-[16px]" />
          {t('contractor.approvedProfile')}
        </div>
      </div>

      <section className="relative overflow-hidden rounded-xl bg-surface-container-lowest p-space-md shadow-sm lg:p-space-xl">
        <div className="absolute bottom-0 left-0 top-0 w-2 bg-secondary" />
        <div className="flex flex-col justify-between gap-space-lg lg:flex-row lg:items-start">
          <div className="flex min-w-0 flex-1 flex-col gap-space-lg sm:flex-row sm:items-start">
            <div className="relative shrink-0">
              {cover?.url ? (
                <img
                  alt={cover.caption || contractor.businessName}
                  className="h-28 w-28 rounded-xl bg-surface-container object-cover shadow-sm sm:h-32 sm:w-32"
                  src={cover.url}
                />
              ) : (
                <div className="flex h-28 w-28 items-center justify-center rounded-xl bg-surface-container text-on-surface-variant sm:h-32 sm:w-32">
                  <Icon className="text-[32px]" name="person" />
                </div>
              )}
              <span className="absolute -bottom-2 -right-2 flex items-center justify-center rounded-full bg-secondary p-1.5 text-on-secondary shadow-md">
                <Icon className="text-[18px]" name="verified" />
              </span>
            </div>
            <div className="flex min-w-0 flex-1 flex-col gap-space-xs">
              <div className="flex flex-wrap items-center gap-space-xs">
                <span className="rounded bg-secondary-container px-space-xs py-0.5 font-label-md uppercase tracking-wider text-on-secondary-container">
                  {t('contractor.approved')}
                </span>
                {Number(contractor.yearsWorking) > 0 ? (
                  <span className="font-label-md text-on-surface-variant">
                    • {contractor.yearsWorking} {t('contractor.yearsWorking')}
                  </span>
                ) : null}
              </div>
              <h1 className="truncate font-headline-lg text-on-surface">{contractor.businessName}</h1>
              <p className="font-body-md-medium text-secondary">
                {areas.length > 0 ? areas.join(', ') : t('contractor.areasNotListed')}
              </p>
              <div className="grid grid-cols-1 gap-space-xs pt-space-xs sm:grid-cols-2">
                <div className="flex items-center gap-space-xs rounded-lg bg-surface-container-low px-space-sm py-1.5 text-on-secondary-container">
                  <Icon name="pin_drop" className="text-[18px] text-secondary" />
                  <span className="font-label-md">{areas.length > 0 ? areas.join(', ') : t('contractor.noAreas')}</span>
                </div>
                <div className="flex items-center gap-space-xs rounded-lg bg-surface-container-low px-space-sm py-1.5 text-on-secondary-container">
                  <Icon name="groups" className="text-[18px] text-secondary" />
                  <span className="font-label-md">
                    {Number(contractor.teamSize) > 0 ? `${contractor.teamSize} ${t('contractor.teamMembers')}` : t('contractor.teamSizeNotListed')}
                  </span>
                </div>
                <div className="flex items-center gap-space-xs rounded-lg bg-surface-container-low px-space-sm py-1.5 text-on-secondary-container">
                  <Icon name="work_history" className="text-[18px] text-secondary" />
                  <span className="font-label-md">
                    {Number(contractor.yearsWorking) > 0 ? `${contractor.yearsWorking} ${t('contractor.yearsWorking')}` : t('contractor.experienceNotListed')}
                  </span>
                </div>
                <div className="flex items-center gap-space-xs rounded-lg bg-surface-container-low px-space-sm py-1.5 text-on-secondary-container">
                  <Icon name="inventory_2" className="text-[18px] text-secondary" />
                  <span className="font-label-md">{packages.length} {t('contractor.publishedPackages')}</span>
                </div>
              </div>
            </div>
          </div>

          <div className="w-full shrink-0 rounded-xl bg-surface-container-low p-space-md lg:w-72">
            <span className="font-label-subscript uppercase tracking-wider text-on-surface-variant">{t('contractor.profileDetails')}</span>
            <div className="mt-space-sm flex flex-col gap-space-sm">
              <div className="flex items-baseline justify-between">
                <span className="font-label-md text-on-surface-variant">{t('contractor.areasServed')}</span>
                <span className="font-headline-sm text-secondary">{areas.length}</span>
              </div>
              <div className="flex items-baseline justify-between">
                <span className="font-label-md text-on-surface-variant">{t('contractor.yearsWorkingLabel')}</span>
                <span className="font-display-lg text-on-surface">{contractor.yearsWorking || '—'}</span>
              </div>
              <div className="flex items-baseline justify-between">
                <span className="font-label-md text-on-surface-variant">{t('contractor.teamSize')}</span>
                <span className="font-display-lg text-on-surface">{contractor.teamSize || '—'}</span>
              </div>
            </div>
            <div className="mt-space-md border-t border-outline-variant pt-space-xs">
              <p className="font-label-subscript text-on-surface-variant">{t('contractor.specialities')}</p>
              <div className="mt-1 flex flex-wrap gap-1">
                {specialities.length > 0 ? (
                  specialities.map((item) => (
                    <span className="rounded bg-surface-container px-1.5 py-0.5 font-label-subscript" key={item}>
                      {item}
                    </span>
                  ))
                ) : (
                  <span className="font-label-subscript text-on-surface-variant">{t('contractor.noSpecialities')}</span>
                )}
              </div>
            </div>
          </div>
        </div>

        <div className="mt-space-lg grid grid-cols-2 gap-space-md rounded-xl bg-surface-container-low/60 p-space-md md:grid-cols-4">
          <div className="flex flex-col">
            <span className="font-label-md uppercase tracking-wide text-on-surface-variant">{t('contractor.areasServed')}</span>
            <span className="mt-0.5 font-headline-sm text-on-surface">{areas.length || '—'}</span>
            <span className="font-label-subscript text-on-surface-variant">{t('contractor.fromApprovedProfile')}</span>
          </div>
          <div className="flex flex-col">
            <span className="font-label-md uppercase tracking-wide text-on-surface-variant">{t('contractor.experience')}</span>
            <span className="mt-0.5 font-headline-sm text-on-surface">{contractor.yearsWorking || '—'} {t('contractor.yearsExperience')}</span>
            <span className="font-label-subscript text-on-surface-variant">{t('contractor.asSubmitted')}</span>
          </div>
          <div className="flex flex-col">
            <span className="font-label-md uppercase tracking-wide text-on-surface-variant">{t('contractor.team')}</span>
            <span className="mt-0.5 font-headline-sm text-on-surface">{contractor.teamSize || '—'} {t('contractor.members')}</span>
            <span className="font-label-subscript text-on-surface-variant">{t('contractor.asSubmitted')}</span>
          </div>
          <div className="flex flex-col">
            <span className="font-label-md uppercase tracking-wide text-on-surface-variant">{t('contractor.packages')}</span>
            <span className="mt-0.5 font-headline-sm text-on-surface">{packages.length}</span>
            <span className="font-label-subscript text-on-surface-variant">{t('contractor.approvedForPublication')}</span>
          </div>
        </div>

        <div className="mt-space-md flex flex-wrap items-center gap-space-sm">
          <SaveContractorButton
            contractorId={id}
            savedIds={saved.ids}
            onToggle={(contractorId) => requireAuth({ run: () => saved.toggle(contractorId) })}
            busy={saved.busyId === String(id)}
          />
          <ErrorNotice error={saved.error} />
          <Link
            className="inline-flex min-h-11 items-center gap-space-xs rounded-lg bg-surface-container-high px-space-sm py-2 font-label-md text-on-surface transition-colors hover:bg-secondary hover:text-on-secondary"
            to="#packages"
          >
            <Icon name="inventory_2" className="text-[16px]" />
            {t('contractor.packages')}
          </Link>
          <Link
            className="inline-flex min-h-11 items-center gap-space-xs rounded-lg bg-surface-container-high px-space-sm py-2 font-label-md text-on-surface transition-colors hover:bg-secondary hover:text-on-secondary"
            to="#photos"
          >
            <Icon name="photo_camera" className="text-[16px]" />
            {t('contractor.photos')}
          </Link>
          <Link
            className="inline-flex min-h-11 items-center gap-space-xs rounded-lg bg-surface-container-high px-space-sm py-2 font-label-md text-on-surface transition-colors hover:bg-secondary hover:text-on-secondary"
            to="/contractors"
          >
            <Icon name="arrow_back" className="text-[16px]" />
            {t('contractor.allContractors')}
          </Link>
        </div>
      </section>

      <section className="rounded-xl bg-surface-container-lowest p-space-md shadow-sm lg:p-space-xl" id="packages">
        <div className="flex flex-col gap-space-md md:flex-row md:items-end md:justify-between">
          <div>
            <span className="font-label-md uppercase tracking-wider text-secondary">{t('contractor.approvedSubmissions')}</span>
            <h2 className="mt-1 font-headline-lg text-on-surface">{t('contractor.packagesTitle')}</h2>
            <p className="mt-1 text-body-md text-on-surface-variant">
              {t('contractor.packagesIntro')}
            </p>
          </div>
        </div>
        <div className="mt-space-lg grid grid-cols-1 gap-space-lg lg:grid-cols-3">
          {packages.length === 0 ? (
            <div className="lg:col-span-3">
              <EmptyState>{t('contractor.noPackagesYet')}</EmptyState>
            </div>
          ) : (
            packages.map((pkg, index) => (
              <PackageCard key={pkg.id} pkg={pkg} featured={index === featuredIndex} />
            ))
          )}
        </div>
        <div className="mt-space-md flex flex-col items-center justify-between gap-space-sm rounded-xl bg-surface-container-low p-space-md sm:flex-row">
          <div className="flex items-center gap-space-sm">
            <Icon name="payments" className="text-[24px] text-secondary" />
            <span className="text-body-md text-on-surface">
              <strong>{t('contractor.milestonePayments')}</strong> {t('contractor.milestonePaymentsText')}
            </span>
          </div>
          <span className="whitespace-nowrap font-label-md text-secondary">{t('contractor.stageByStage')}</span>
        </div>
      </section>

      <section className="flex flex-col gap-space-md" id="photos">
        <div className="flex flex-col justify-between gap-space-sm sm:flex-row sm:items-end">
          <div>
            <span className="font-label-md uppercase tracking-wider text-secondary">{t('contractor.approvedWork')}</span>
            <h2 className="mt-1 font-headline-lg text-on-surface">{t('contractor.sitePhotos')}</h2>
            <p className="mt-1 text-body-md text-on-surface-variant">
              {t('contractor.photosIntro')}
            </p>
          </div>
          <span className="self-start rounded-full bg-surface-container-high px-space-sm py-1 font-label-md text-on-surface-variant">
            {photos.length} {t('contractor.approvedPhotosCount')}
          </span>
        </div>
        {photos.length === 0 ? (
          <EmptyState>{t('contractor.noPhotosUploaded')}</EmptyState>
        ) : (
          <div className="grid grid-cols-1 gap-space-lg md:grid-cols-2 lg:grid-cols-3">
            {photos.map((photo) => (
              <article className="overflow-hidden rounded-xl bg-surface-container-lowest shadow-sm" key={photo.id}>
                <div className="relative h-56 bg-surface-container">
                  <img
                    alt={photo.caption || `${contractor.businessName} photo`}
                    className="h-full w-full object-cover"
                    src={photo.url}
                  />
                  <span className="absolute left-2 top-2 rounded bg-secondary px-1.5 py-0.5 font-label-subscript text-on-secondary">
                    {titleCase(photo.kind || 'photo')}
                  </span>
                </div>
                <div className="p-space-sm">
                  <p className="font-body-md text-on-surface">{photo.caption || t('contractor.noCaption')}</p>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      <PublicReviews contractorId={id} />

      <div className="sticky bottom-4 z-40 rounded-xl bg-surface-container-lowest/95 p-space-md shadow-xl backdrop-blur-md lg:p-space-lg">
        <div className="flex flex-col items-center justify-between gap-space-md lg:flex-row">
          <div className="flex items-center gap-space-md">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-secondary-container text-on-secondary-container">
              <Icon name="shield_with_house" className="text-[28px]" />
            </div>
            <div>
              <div className="flex items-center gap-space-xs">
                <span className="font-headline-sm text-on-surface">{contractor.businessName}</span>
                <span className="hidden rounded-full bg-secondary-container px-2 py-0.5 font-label-subscript text-on-secondary-container sm:inline-flex">
                  {t('contractor.approved')}
                </span>
              </div>
              <p className="text-body-md text-on-surface-variant">
                {t('contractor.milestoneStageByStage')} • {PAYMENT_WORDING.publicPaymentsRecorded}
              </p>
            </div>
          </div>
          <div className="flex w-full flex-col gap-space-sm sm:flex-row lg:w-auto">
            <Link
              className="flex items-center justify-center gap-space-xs rounded-xl border border-secondary px-space-md py-3 font-label-lg text-secondary transition-colors hover:bg-secondary hover:text-on-secondary"
              to="#photos"
            >
              <Icon name="photo_camera" className="text-[20px]" />
              {t('contractor.viewApprovedPhotos')}
            </Link>
            <Link
              className="flex items-center justify-center gap-space-xs rounded-xl bg-primary-container px-space-lg py-3 font-label-lg font-bold text-on-primary-container shadow-md transition-all hover:brightness-105 active:scale-[0.99]"
              to="#packages"
            >
              <Icon name="assignment" className="text-[22px]" />
              {t('contractor.reviewPackages')}
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function PublicApp({ path }) {
  const contractorMatch = path.match(/^\/contractors\/([^/]+)\/?$/);

  let page;
  if (contractorMatch) {
    page = <ContractorPage id={decodeURIComponent(contractorMatch[1])} />;
  } else if (path === '/contractors' || path === '/contractors/') {
    page = <ContractorsPage />;
  } else {
    page = <HomePage />;
  }

  return (
    <SignInProvider>
      <PublicShell path={path}>{page}</PublicShell>
    </SignInProvider>
  );
}
