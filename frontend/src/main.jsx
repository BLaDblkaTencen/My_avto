import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  BrowserRouter, Link, Navigate, NavLink, Outlet, Route, Routes, useLocation, useNavigate,
} from "react-router-dom";
import { api, PlanRequest, setCsrf } from "./api.js";
import { guestRequest, startGuestPlan, storedGuestPlan } from "./guest.js";
import { AuthPage, Landing, Setup, Transfer } from "./onboarding.jsx";
import { Dashboard, WorkDetails, WorkEditor, Works } from "./works.jsx";
import { ErrorMessage, Loading, PageTitle } from "./ui.jsx";
import "./styles.css";

function Shell({ account, car, logout, guestPlan }) {
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const { pathname } = useLocation();
  const internal = pathname === "/setup" || pathname === "/app" || pathname.startsWith("/works");
  async function handleLogout() {
    setError(null);
    setBusy(true);
    try { await logout(); }
    catch (failure) { setError(failure); }
    finally { setBusy(false); }
  }
  return <>
    <header className="site-header">
      <div className="header-inner">
        <Link to={account ? "/app" : "/"} className="brand">
          АвтоТО
        </Link>
        <nav className="top-nav" aria-label="Основная навигация">
          {car && <>
            <NavLink end to="/app">Главная</NavLink>
            <NavLink to="/works">Работы</NavLink>
          </>}
          {account
            ? <button className="text-button" disabled={busy} onClick={handleLogout}>Выйти</button>
            : <Link className="button secondary" to="/login">Войти</Link>}
        </nav>
      </div>
      {error && <div className="header-error"><ErrorMessage error={error} /></div>}
    </header>
    <main className="main">
      {internal && !account && guestPlan && <aside className="panel guest-banner">
        <p>Гостевой план хранится в этом браузере.</p>
        {car && <Link to="/register">Сохранить план в аккаунте</Link>}
      </aside>}
      {internal && account && guestPlan?.car && <aside className="panel guest-banner">
        <Link to="/transfer">Сохранить гостевой план в аккаунте</Link>
      </aside>}
      <Outlet />
    </main>
  </>;
}

function RequirePlan({ access }) {
  return access ? <Outlet /> : <Navigate to="/login" replace />;
}

function RequireCar({ car }) {
  return car ? <Outlet /> : <Navigate to="/setup" replace />;
}

function NotFound() {
  return <><PageTitle title="Страница не найдена" /><Link className="button primary" to="/">На главную</Link></>;
}

function App() {
  const [account, setAccount] = useState(null);
  const [accountCar, setAccountCar] = useState(null);
  const [guestPlan, setGuestPlan] = useState(storedGuestPlan);
  const [guestError, setGuestError] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [attempt, retry] = useState(0);
  const navigate = useNavigate();

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function restore() {
      setLoading(true);
      setError(null);
      try {
        const session = await api("/session", { signal });
        const vehicle = await api("/car", { signal });
        if (signal.aborted) return;
        setCsrf(session.csrf);
        setAccount(session);
        setAccountCar(vehicle);
      } catch (failure) {
        if (signal.aborted) return;
        if (failure.status !== 401 && !storedGuestPlan()) setError(failure);
      } finally {
        if (!signal.aborted) setLoading(false);
      }
    }
    restore();
    return () => controller.abort();
  }, [attempt]);

  useEffect(() => {
    function clearAccount() {
      setAccount(null);
      setAccountCar(null);
      setCsrf(null);
      navigate("/login", { replace: true });
    }
    window.addEventListener("avtoto-session-ended", clearAccount);
    return () => window.removeEventListener("avtoto-session-ended", clearAccount);
  }, [navigate]);

  async function authenticate(mode, body) {
    const session = await api(`/${mode}`, { method: "POST", body });
    const vehicle = mode === "register" ? null : await api("/car");
    setCsrf(session.csrf);
    setAccount(session);
    setAccountCar(vehicle);
    const saved = storedGuestPlan();
    setGuestPlan(saved);
    navigate(saved?.car ? "/transfer" : vehicle ? "/app" : "/setup", { replace: true });
  }

  async function logout() {
    await api("/logout", { method: "POST" });
    setCsrf(null);
    setAccount(null);
    setAccountCar(null);
    navigate("/", { replace: true });
  }

  function startGuest() {
    try {
      const plan = startGuestPlan();
      setGuestPlan(plan);
      setError(null);
      setGuestError(null);
      navigate(plan.car ? "/app" : "/setup");
    } catch (failure) {
      setGuestError(failure);
    }
  }

  function updateCar(vehicle) {
    if (account) setAccountCar(vehicle);
    else setGuestPlan(storedGuestPlan());
  }

  function finishImport(vehicle) {
    setGuestPlan(storedGuestPlan());
    setAccountCar(vehicle);
    navigate("/app", { replace: true });
  }

  const car = account ? accountCar : guestPlan?.car;
  const guest = !account && Boolean(guestPlan);
  const accountEntry = guestPlan?.car ? "/transfer" : "/app";
  if (loading) return <main className="main"><Loading /></main>;
  return <PlanRequest.Provider value={guest ? guestRequest : api}>
    {error && <div className="header-error"><ErrorMessage error={error} retry={() => retry(value => value + 1)} /></div>}
    <Routes>
    <Route element={<Shell account={account} car={car} logout={logout} guestPlan={guestPlan} />}>
      <Route index element={<Landing account={account} guest={guest} onGuest={startGuest} guestError={guestError} />} />
      <Route path="login" element={account ? <Navigate to={accountEntry} replace /> : <AuthPage key="login" mode="login" authenticate={authenticate} />} />
      <Route path="register" element={account ? <Navigate to={accountEntry} replace /> : <AuthPage key="register" mode="register" authenticate={authenticate} />} />
      <Route path="transfer" element={account
        ? <Transfer accountCar={accountCar} onImported={finishImport}
          onRefreshAccount={async () => setAccountCar(await api("/car"))} />
        : <Navigate to="/login" replace />} />
      <Route element={<RequirePlan access={account || guest} />}>
        <Route path="setup" element={car ? <Navigate to="/app" replace /> : <Setup onCreated={updateCar} />} />
        <Route element={<RequireCar car={car} />}>
          <Route path="app" element={<Dashboard car={car} updateCar={updateCar} />} />
          <Route path="works" element={<Works />} />
          <Route path="works/new" element={<WorkEditor key="new" />} />
          <Route path="works/:id" element={<WorkDetails />} />
          <Route path="works/:id/edit" element={<WorkEditor key="edit" />} />
        </Route>
      </Route>
      <Route path="*" element={<NotFound />} />
    </Route>
    </Routes>
  </PlanRequest.Provider>;
}

createRoot(document.getElementById("root")).render(<BrowserRouter><App /></BrowserRouter>);
