"""Auditoria dos commits do Agente Orquestrador pela API do GitHub

Revision ID: b8e1f4a2c6d3
Revises: a7d2e9c4b1f8
Create Date: 2026-12-11 10:00:00

"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import mysql


revision = 'b8e1f4a2c6d3'
down_revision = 'a7d2e9c4b1f8'
branch_labels = None
depends_on = None

TEXTO_LONGO = sa.Text().with_variant(mysql.LONGTEXT(), 'mysql', 'mariadb')


def upgrade():
    if 'commit_orquestrador' in sa.inspect(op.get_bind()).get_table_names():
        return
    op.create_table('commit_orquestrador',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('data', sa.DateTime(), nullable=False),
        sa.Column('usuario', sa.String(length=120), nullable=True),
        sa.Column('repositorio', sa.String(length=150), nullable=True),
        sa.Column('branch_base', sa.String(length=200), nullable=True),
        sa.Column('ramo', sa.String(length=200), nullable=True),
        sa.Column('modo', sa.String(length=10), nullable=True),
        sa.Column('status', sa.String(length=20), nullable=False),
        sa.Column('sha', sa.String(length=40), nullable=True),
        sa.Column('url', sa.String(length=300), nullable=True),
        sa.Column('pr_url', sa.String(length=300), nullable=True),
        sa.Column('pr_numero', sa.Integer(), nullable=True),
        sa.Column('arquivos', TEXTO_LONGO, nullable=True),
        sa.Column('mensagem', sa.String(length=255), nullable=True),
        sa.Column('erro', TEXTO_LONGO, nullable=True),
        sa.Column('rdm', sa.String(length=30), nullable=True),
        sa.PrimaryKeyConstraint('id'))
    op.create_index('ix_commit_orquestrador_data', 'commit_orquestrador', ['data'])


def downgrade():
    op.drop_index('ix_commit_orquestrador_data', table_name='commit_orquestrador')
    op.drop_table('commit_orquestrador')
