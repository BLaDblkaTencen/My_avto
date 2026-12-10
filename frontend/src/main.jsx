import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  BrowserRouter, Link, Navigate, NavLink, Outlet, Route, Routes, useNavigate,
} from "react-router-dom";
import { api, setCsrf } from "./api.js";
import { AuthPage, Landing, Setup } from "./onboarding.jsx";
import { Dashboard, WorkDetails, WorkEditor, Works } from "./works.jsx";
import { ErrorMessage, Loading, PageTitle } from "./ui.jsx";
import "./styles.css";

function Shell({ account, car, logout }) {
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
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
          {account && car && <>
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
    <main className="main"><Outlet /></main>
  </>;
}

function RequireAccount({ account }) {
  return account ? <Outlet /> : <Navigate to="/login" replace />;
}

function RequireCar({ car }) {
  return car ? <Outlet /> : <Navigate to="/setup" replace />;
}

function NotFound() {
  return <><PageTitle title="Страница не найдена" /><Link className="button primary" to="/">На главную</Link></>;
}

function App() {
  const [account, setAccount] = useState(null);
  const [car, setCar] = useState(null);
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
        setCar(vehicle);
      } catch (failure) {
        if (signal.aborted) return;
        if (failure.status !== 401) setError(failure);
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
      setCar(null);
      setCsrf(null);
    }
    window.addEventListener("avtoto-session-ended", clearAccount);
    return () => window.removeEventListener("avtoto-session-ended", clearAccount);
  }, []);

  async function authenticate(mode, body) {
    const session = await api(`/${mode}`, { method: "POST", body });
    const vehicle = mode === "register" ? null : await api("/car");
    setCsrf(session.csrf);
    setAccount(session);
    setCar(vehicle);
    navigate(vehicle ? "/app" : "/setup", { replace: true });
  }

  async function logout() {
    await api("/logout", { method: "POST" });
    setCsrf(null);
    setAccount(null);
    setCar(null);
    navigate("/", { replace: true });
  }

  if (loading) return <main className="main"><Loading /></main>;
  if (error) return <main className="main"><ErrorMessage error={error} retry={() => retry(value => value + 1)} /></main>;
  return <Routes>
    <Route element={<Shell account={account} car={car} logout={logout} />}>
      <Route index element={<Landing account={account} />} />
      <Route path="login" element={account ? <Navigate to="/app" replace /> : <AuthPage key="login" mode="login" authenticate={authenticate} />} />
      <Route path="register" element={account ? <Navigate to="/app" replace /> : <AuthPage key="register" mode="register" authenticate={authenticate} />} />
      <Route element={<RequireAccount account={account} />}>
        <Route path="setup" element={car ? <Navigate to="/app" replace /> : <Setup onCreated={setCar} />} />
        <Route element={<RequireCar car={car} />}>
          <Route path="app" element={<Dashboard car={car} updateCar={setCar} />} />
          <Route path="works" element={<Works />} />
          <Route path="works/new" element={<WorkEditor key="new" />} />
          <Route path="works/:id" element={<WorkDetails />} />
          <Route path="works/:id/edit" element={<WorkEditor key="edit" />} />
        </Route>
      </Route>
      <Route path="*" element={<NotFound />} />
    </Route>
  </Routes>;
}

createRoot(document.getElementById("root")).render(<BrowserRouter><App /></BrowserRouter>);
