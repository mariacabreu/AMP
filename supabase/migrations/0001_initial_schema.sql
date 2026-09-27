-- =================================================================
-- AMP - Migracao Inicial Supabase PostgreSQL (6 tabelas + indices)
-- Projeto REF: 
-- =================================================================
-- Como usar:
--   1. Abra Supabase Dashboard -> SQL Editor -> New Query
--   2. Cole TODO este arquivo
--   3. Clique em "Run" (botao verde)
--   4. Va em Table Editor para confirmar as 6 tabelas
-- =================================================================

-- 1. TABELA: user (usuarios do app)
CREATE TABLE IF NOT EXISTS public."user" (
    id SERIAL PRIMARY KEY,
    full_name VARCHAR(100) NOT NULL,
    email VARCHAR(120) NOT NULL UNIQUE,
    password VARCHAR(255) NOT NULL,
    is_premium BOOLEAN DEFAULT FALSE,
    plan_type VARCHAR(20) DEFAULT 'free',
    premium_expires_at VARCHAR(50),
    reminder_frequency VARCHAR(50) DEFAULT 'biweekly',
    phone VARCHAR(20),
    avatar TEXT,
    notifications_enabled BOOLEAN DEFAULT TRUE,
    notif_maintenance BOOLEAN DEFAULT TRUE,
    notif_obd BOOLEAN DEFAULT TRUE,
    notif_fuel BOOLEAN DEFAULT TRUE,
    notif_tips BOOLEAN DEFAULT TRUE,
    notif_milestones BOOLEAN DEFAULT TRUE,
    notif_system BOOLEAN DEFAULT TRUE,
    premium_ai_insights BOOLEAN DEFAULT TRUE,
    premium_predictive BOOLEAN DEFAULT TRUE,
    premium_driving_analysis BOOLEAN DEFAULT TRUE,
    premium_seasonal BOOLEAN DEFAULT TRUE,
    premium_smart_frequency BOOLEAN DEFAULT TRUE,
    last_notif_generation VARCHAR(50)
);

-- 2. TABELA: vehicle (veiculos dos usuarios)
CREATE TABLE IF NOT EXISTS public.vehicle (
    id SERIAL PRIMARY KEY,
    brand VARCHAR(50) NOT NULL,
    model VARCHAR(50) NOT NULL,
    year INTEGER NOT NULL,
    transmission VARCHAR(20),
    mileage INTEGER,
    fuel_type VARCHAR(20),
    engine_type VARCHAR(50),
    usage_type VARCHAR(50),
    user_id INTEGER NOT NULL REFERENCES public."user"(id) ON DELETE CASCADE,
    last_oil_change INTEGER DEFAULT 0,
    last_belt_change INTEGER DEFAULT 0,
    last_brake_change INTEGER DEFAULT 0
);

-- 3. TABELA: maintenance_history (historico de manutencao por veiculo)
CREATE TABLE IF NOT EXISTS public.maintenance_history (
    id SERIAL PRIMARY KEY,
    vehicle_id INTEGER NOT NULL REFERENCES public.vehicle(id) ON DELETE CASCADE,
    item VARCHAR(100) NOT NULL,
    last_km INTEGER NOT NULL,
    last_date VARCHAR(20),
    cost FLOAT DEFAULT 0.0,
    liters FLOAT DEFAULT 0.0
);

-- 4. TABELA: obd_scan (scaneamentos OBD Bluetooth)
CREATE TABLE IF NOT EXISTS public.obd_scan (
    id SERIAL PRIMARY KEY,
    vehicle_id INTEGER NOT NULL REFERENCES public.vehicle(id) ON DELETE CASCADE,
    scan_date VARCHAR(50) NOT NULL,
    dtc_codes JSONB DEFAULT '[]'::jsonb,
    live_data JSONB DEFAULT '{}'::jsonb,
    connected_device VARCHAR(100)
);

-- 5. TABELA: notification (notificacoes push/in-app)
CREATE TABLE IF NOT EXISTS public.notification (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES public."user"(id) ON DELETE CASCADE,
    vehicle_id INTEGER REFERENCES public.vehicle(id) ON DELETE SET NULL,
    title VARCHAR(120) NOT NULL,
    description TEXT NOT NULL,
    notification_type VARCHAR(40) DEFAULT 'system',
    priority VARCHAR(20) DEFAULT 'medium',
    read BOOLEAN NOT NULL DEFAULT FALSE,
    ai_generated BOOLEAN NOT NULL DEFAULT FALSE,
    premium_only BOOLEAN NOT NULL DEFAULT FALSE,
    action VARCHAR(80),
    payload JSONB DEFAULT '{}'::jsonb,
    created_at VARCHAR(50) NOT NULL
);

-- Indices para notification (performance em buscas por usuario)
CREATE INDEX IF NOT EXISTS idx_notif_user_id ON public.notification(user_id);
CREATE INDEX IF NOT EXISTS idx_notif_user_read ON public.notification(user_id, read);

-- 6. TABELA: subscription (assinaturas Mercado Pago / planos Premium)
CREATE TABLE IF NOT EXISTS public.subscription (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES public."user"(id) ON DELETE CASCADE,
    plan_type VARCHAR(20) NOT NULL,
    amount FLOAT NOT NULL,
    mp_preapproval_id VARCHAR(80),
    mp_preapproval_plan_id VARCHAR(80),
    mp_payer_email VARCHAR(120),
    mp_payment_id VARCHAR(80),
    mp_payment_method VARCHAR(30),
    init_point TEXT,
    status VARCHAR(30) NOT NULL DEFAULT 'pending',
    raw_payload JSONB DEFAULT '{}'::jsonb,
    created_at VARCHAR(50) NOT NULL,
    updated_at VARCHAR(50) NOT NULL
);

-- Indices para subscription (performance)
CREATE INDEX IF NOT EXISTS idx_subs_user_id ON public.subscription(user_id);
CREATE INDEX IF NOT EXISTS idx_subs_mp_preapproval ON public.subscription(mp_preapproval_id);
CREATE INDEX IF NOT EXISTS idx_subs_user_status ON public.subscription(user_id, status);

-- =================================================================
-- FIM DA MIGRACAO
-- =================================================================
-- Se tudo deu certo, voce vera no Table Editor estas 6 tabelas:
--   1. user
--   2. vehicle
--   3. maintenance_history
--   4. obd_scan
--   5. notification
--   6. subscription
-- =================================================================
