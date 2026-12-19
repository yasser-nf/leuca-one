-- Phase 1 — new stock movement kinds.
-- Run this file alone and let it commit before 007.
-- PostgreSQL will not let a later statement in the same transaction
-- use an enum value that was added in that transaction.

alter type public.stock_movement_type add value if not exists 'reception';
alter type public.stock_movement_type add value if not exists 'sale';
alter type public.stock_movement_type add value if not exists 'return';
alter type public.stock_movement_type add value if not exists 'damage';
alter type public.stock_movement_type add value if not exists 'adjustment';
alter type public.stock_movement_type add value if not exists 'transfer_in';
alter type public.stock_movement_type add value if not exists 'transfer_out';
alter type public.stock_movement_type add value if not exists 'order_reserved';
alter type public.stock_movement_type add value if not exists 'order_released';
