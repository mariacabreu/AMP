from flask import Flask, jsonify
from flask_sqlalchemy import SQLAlchemy
from flask_cors import CORS
from sqlalchemy import inspect, text
from app.config.config import Config
import os

db = SQLAlchemy()


def ensure_database_schema():
    inspector = inspect(db.engine)

    if 'user' not in inspector.get_table_names():
        return

    user_columns = {column['name'] for column in inspector.get_columns('user')}
    missing_user_columns = []

    if 'plan_type' not in user_columns:
        missing_user_columns.append(
            'ALTER TABLE "user" ADD COLUMN plan_type VARCHAR(20) DEFAULT \'free\''
        )
    if 'premium_expires_at' not in user_columns:
        missing_user_columns.append(
            'ALTER TABLE "user" ADD COLUMN premium_expires_at VARCHAR(50)'
        )
    if 'reminder_frequency' not in user_columns:
        missing_user_columns.append(
            'ALTER TABLE "user" ADD COLUMN reminder_frequency VARCHAR(50) DEFAULT \'biweekly\''
        )
    if 'phone' not in user_columns:
        missing_user_columns.append(
            'ALTER TABLE "user" ADD COLUMN phone VARCHAR(20)'
        )
    if 'avatar' not in user_columns:
        missing_user_columns.append(
            'ALTER TABLE "user" ADD COLUMN avatar TEXT'
        )

    if not missing_user_columns:
        return

    with db.engine.begin() as connection:
        for statement in missing_user_columns:
            connection.execute(text(statement))


def create_app(config_class=Config):
    app = Flask(__name__)
    app.config.from_object(config_class)

    db_uri = app.config.get('SQLALCHEMY_DATABASE_URI')
    if db_uri and 'postgres' in db_uri.lower():
        # sslmode vem da própria URI (?sslmode=require no Supabase),
        # permitindo também Postgres local sem SSL (Docker).
        app.config['SQLALCHEMY_ENGINE_OPTIONS'] = {
            'pool_size': 5,
            'max_overflow': 10,
            'pool_recycle': 180,
            'pool_pre_ping': True,
            'connect_args': {
                'connect_timeout': 30,
            }
        }
    elif db_uri and db_uri.startswith('sqlite'):
        app.config['SQLALCHEMY_ENGINE_OPTIONS'] = {
            'connect_args': {'check_same_thread': False}
        }

    db.init_app(app)
    CORS(
        app,
        resources={r"/*": {
            "origins": [
                "http://localhost:8081",
                "http://127.0.0.1:8081",
                "http://localhost:19006",
                "http://127.0.0.1:19006",
                "*",
            ],
            "methods": ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
            "allow_headers": [
                "Content-Type", "Authorization", "X-Requested-With", "Accept",
                "Origin", "Access-Control-Request-Method", "Access-Control-Request-Headers",
            ],
            "expose_headers": ["Content-Type", "Authorization"],
            "supports_credentials": True,
            "max_age": 3600,
        }},
    )

    # Resposta global para OPTIONS preflight
    @app.before_request
    def handle_cors_preflight():
        from flask import request as _req, make_response as _mk
        if _req.method == "OPTIONS":
            origin = _req.headers.get("Origin", "*")
            resp = _mk("", 204)
            resp.headers["Access-Control-Allow-Origin"] = origin
            resp.headers["Access-Control-Allow-Methods"] = "GET, POST, PUT, PATCH, DELETE, OPTIONS"
            req_headers = _req.headers.get("Access-Control-Request-Headers", "")
            if req_headers:
                resp.headers["Access-Control-Allow-Headers"] = req_headers
            else:
                resp.headers["Access-Control-Allow-Headers"] = "Content-Type, Authorization, X-Requested-With, Accept, Origin"
            resp.headers["Access-Control-Allow-Credentials"] = "true"
            resp.headers["Access-Control-Max-Age"] = "3600"
            return resp

    @app.after_request
    def inject_cors_headers(response):
        from flask import request as _req
        origin = _req.headers.get("Origin")
        if origin:
            response.headers["Access-Control-Allow-Origin"] = origin
        else:
            response.headers["Access-Control-Allow-Origin"] = "*"
        response.headers["Access-Control-Allow-Methods"] = "GET, POST, PUT, PATCH, DELETE, OPTIONS"
        response.headers["Access-Control-Allow-Headers"] = "Content-Type, Authorization, X-Requested-With, Accept, Origin"
        response.headers["Access-Control-Allow-Credentials"] = "true"
        return response

    # Root route
    @app.route('/', methods=['GET'])
    def index():
        return jsonify({
            'message': 'AMP Backend API is running',
            'status': 'ok'
        }), 200

    from app.routes.vehicle_routes import vehicle_bp
    from app.routes.user_routes import user_bp
    from app.routes.payment_routes import payment_bp

    app.register_blueprint(vehicle_bp)
    app.register_blueprint(user_bp)
    app.register_blueprint(payment_bp)

    with app.app_context():
        db.create_all()
        ensure_database_schema()

    return app

