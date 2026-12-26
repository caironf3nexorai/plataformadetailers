import React, { useState, useEffect } from 'react';
import { NavLink, Link, useLocation } from 'react-router-dom';
import {
  LayoutDashboard,
  CalendarDays,
  Users,
  SprayCan,
  FileText,
  Package,
  TrendingUp,
  LogOut,
  ChevronDown,
  ShieldCheck,
  FlaskConical,
  Gift,
  DollarSign,
  GraduationCap,
  FolderArchive,
  Building2,
  Award,
  Sparkles,
  Lock,
  ClipboardList,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { usePermissao } from '../../hooks/usePermissao';
import { usePlano } from '../../hooks/usePlano';
import { Badge } from '../ui/Badge';
import { CentralNotificacoesMenu } from '../notificacoes/CentralNotificacoesMenu';
import { LogoNuvemWash } from '../ui/LogoNuvemWash';
import { supabase } from '../../lib/supabase';

interface NavItem {
  path: string;
  label: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
  visible: boolean;
  featureKey?: string;
  badge?: string | number;
}

interface NavGroup {
  titulo: string;
  itens: NavItem[];
}

export const SidebarNav: React.FC = () => {
  const location = useLocation();
  const { tenant, userTenants, trocarTenant, signOut, profile, membership } = useAuth();
  const { isOperador, podeVerFinanceiro, podeGerirEstoque, podeGerirServicos } = usePermissao();
  const { nomePlano, temFeature } = usePlano();
  const [isPlatformAdminUser, setIsPlatformAdminUser] = useState(false);
  const [isPartnerUser, setIsPartnerUser] = useState(false);
  const [feedbacksNovos, setFeedbacksNovos] = useState(0);

  useEffect(() => {
    async function checkRoles() {
      try {
        const { data: statusData } = await supabase.rpc('obter_status_usuario_atual');
        if (statusData) {
          if (statusData.is_admin) {
            setIsPlatformAdminUser(true);
            const { data: countData } = await supabase.rpc('admin_obter_contador_feedbacks_novos');
            if (countData) setFeedbacksNovos(Number(countData));
          }
          if (statusData.is_partner) {
            setIsPartnerUser(true);
          }
        } else {
          const { data } = await supabase.rpc('is_platform_admin');
          if (data) setIsPlatformAdminUser(true);
        }
      } catch (err) {
        // Silently fail
      }
    }
    checkRoles();

    const handleAtualizarContador = async () => {
      try {
        const { data: countData } = await supabase.rpc('admin_obter_contador_feedbacks_novos');
        setFeedbacksNovos(countData ? Number(countData) : 0);
      } catch (err) {
        // Silently fail
      }
    };

    window.addEventListener('feedbacks_atualizados', handleAtualizarContador);
    window.addEventListener('focus', handleAtualizarContador);
    return () => {
      window.removeEventListener('feedbacks_atualizados', handleAtualizarContador);
      window.removeEventListener('focus', handleAtualizarContador);
    };
  }, []);

  const navGroups: NavGroup[] = [
    {
      titulo: 'OPERAÇÃO',
      itens: [
        { path: '/', label: 'Dashboard', icon: LayoutDashboard, visible: !isOperador },
        { path: '/agenda', label: 'Agenda', icon: CalendarDays, visible: true, featureKey: 'agenda' },
        { path: '/ordens-servico', label: 'Ordens de Serviço', icon: ClipboardList, visible: true, featureKey: 'agenda' },
        { path: '/clientes', label: 'Clientes', icon: Users, visible: true, featureKey: 'clientes_veiculos' },
        { path: '/orcamentos', label: 'Orçamentos', icon: FileText, visible: podeVerFinanceiro() },
        { path: '/servicos', label: 'Serviços', icon: SprayCan, visible: podeGerirServicos(), featureKey: 'servicos_catalogo' },
        { path: '/estoque', label: 'Estoque', icon: Package, visible: podeGerirEstoque(), featureKey: 'estoque' },
      ],
    },
    {
      titulo: 'FINANCEIRO & ESTRATÉGIA',
      itens: [
        { path: '/financeiro', label: 'Financeiro', icon: TrendingUp, visible: podeVerFinanceiro(), featureKey: 'relatorios_dre' },
        { path: '/servicos/precificacao', label: 'Precificação', icon: DollarSign, visible: podeVerFinanceiro(), featureKey: 'financeiro_custo_hora' },
      ],
    },
    {
      titulo: 'RECURSOS & CONTEÚDO',
      itens: [
        { path: '/treinamentos', label: 'Academia Detailer', icon: GraduationCap, visible: true, featureKey: 'treinamentos' },
        { path: '/arquivos-digitais', label: 'Arquivos Digitais', icon: FolderArchive, visible: podeGerirServicos(), featureKey: 'arquivos_digitais' },
        { path: '/diluicao', label: 'Diluição', icon: FlaskConical, visible: true, featureKey: 'calculadora_diluicao' },
        { path: '/indique', label: 'Indique e Ganhe', icon: Gift, visible: true, featureKey: 'programa_indicacao' },
      ],
    },
    {
      titulo: 'GESTÃO & SISTEMA',
      itens: [
        { path: '/configuracoes', label: 'Minha Oficina', icon: Building2, visible: true },
        { path: '/planos', label: 'Planos & Assinatura', icon: Sparkles, visible: !isOperador },
      ],
    },
  ];

  return (
    <aside className="hidden lg:flex flex-col w-[240px] h-screen fixed left-0 top-0 bg-graphite-800 border-r border-graphite-600 z-10">
      {/* Brand Master NuvemWash */}
      <div className="px-5 py-3.5 border-b border-graphite-700/70 flex items-center justify-between bg-graphite-900/60">
        <Link to="/" className="hover:opacity-90 transition-opacity flex items-center">
          <LogoNuvemWash size="xs" height={22} />
        </Link>
        <CentralNotificacoesMenu align="left" />
      </div>

      {/* Header do Tenant e Seletor se houver múltiplos */}
      <div className="p-4 border-b border-graphite-600 flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          {userTenants.length > 1 ? (
            <div className="relative flex-1">
              <select
                value={tenant?.id || ''}
                onChange={(e) => trocarTenant(e.target.value)}
                className="w-full bg-graphite-900 border border-graphite-600 rounded px-2.5 py-1.5 font-display text-[13px] text-amber-500 font-bold outline-none cursor-pointer appearance-none pr-8"
              >
                {userTenants.map((ut) => (
                  <option key={ut.tenant.id} value={ut.tenant.id}>
                    {ut.tenant.nome}
                  </option>
                ))}
              </select>
              <ChevronDown size={16} className="absolute right-2.5 top-2.5 text-vapor-400 pointer-events-none" />
            </div>
          ) : (
            <h2 className="font-display text-[14.5px] text-vapor-100 font-bold tracking-wider truncate flex-1" title={tenant?.nome || 'Minha Oficina'}>
              {tenant?.nome || 'Minha Oficina'}
            </h2>
          )}
        </div>

        <div className="flex items-center justify-between">
          <Link
            to="/planos"
            title="Clique para ver os planos e fazer upgrade"
            className="group inline-flex items-center focus:outline-none"
          >
            <Badge
              tone="amber"
              className="cursor-pointer transition-all duration-200 group-hover:bg-amber-500/25 group-hover:border-amber-500/60 group-hover:scale-[1.03] group-active:scale-[0.98] flex items-center gap-1.5 shadow-sm"
            >
              <span>Plano {nomePlano}</span>
              {nomePlano?.toLowerCase() === 'free' && (
                <span className="font-mono text-[9px] bg-amber-500 text-graphite-950 font-extrabold px-1 py-0.2 rounded uppercase tracking-tighter">
                  UPGRADE
                </span>
              )}
              <Sparkles size={11} className="text-amber-400 opacity-70 group-hover:opacity-100 group-hover:rotate-12 transition-all" />
            </Badge>
          </Link>
          {membership && (
            <span className="font-mono text-[11px] text-vapor-400 uppercase tracking-wider">
              {membership.role}
            </span>
          )}
        </div>

        {/* Botão de Atalho para o Painel Admin da Plataforma com Badge em Âmbar */}
        {isPlatformAdminUser && (
          <NavLink
            to="/admin"
            className="mt-1 flex items-center justify-between space-x-2 bg-gradient-to-r from-amber-500/20 to-amber-600/20 border border-amber-500/40 text-amber-400 font-bold text-xs py-2 px-3 rounded-lg hover:bg-amber-500/30 transition shadow-inner"
          >
            <div className="flex items-center space-x-2">
              <ShieldCheck size={16} className="text-amber-400" />
              <span>PAINEL ADMIN</span>
            </div>
            {feedbacksNovos > 0 && (
              <span className="bg-amber-500 text-graphite-950 font-extrabold px-1.5 py-0.5 rounded-full text-[10px] shadow">
                {feedbacksNovos}
              </span>
            )}
          </NavLink>
        )}

        {/* Botão de Atalho para o Painel do Parceiro (exclusivo para quem for parceiro confirmado) */}
        {isPartnerUser && (
          <NavLink
            to="/parceiro/painel"
            className="mt-1 flex items-center justify-between space-x-2 bg-gradient-to-r from-emerald-500/20 to-teal-600/20 border border-emerald-500/40 text-emerald-400 font-bold text-xs py-2 px-3 rounded-lg hover:bg-emerald-500/30 transition shadow-inner"
          >
            <div className="flex items-center space-x-2">
              <Award size={16} className="text-emerald-400" />
              <span>PAINEL DO PARCEIRO</span>
            </div>
            <span className="font-mono text-[9px] bg-emerald-500/30 text-emerald-300 px-1.5 py-0.5 rounded font-bold uppercase tracking-wider">
              AFILIADO
            </span>
          </NavLink>
        )}
      </div>

      {/* Menus Filtrados por Permissão e Agrupados por Categoria */}
      <nav className="flex-1 py-3 flex flex-col gap-4 overflow-y-auto custom-scrollbar">
        {navGroups.map((grupo) => {
          const itensVisiveis = grupo.itens.filter((item) => item.visible);
          if (itensVisiveis.length === 0) return null;

          return (
            <div key={grupo.titulo} className="flex flex-col">
              <div className="px-6 pb-1.5 pt-1">
                <span className="font-mono text-[10px] uppercase font-semibold tracking-wider text-vapor-400/80">
                  {grupo.titulo}
                </span>
              </div>

              <div className="flex flex-col gap-0.5">
                {itensVisiveis.map((item) => {
                  const isItemActive = (reactRouterActive: boolean) => {
                    if (item.path === '/servicos') {
                      return (
                        (location.pathname === '/servicos' ||
                          location.pathname.startsWith('/servicos/novo') ||
                          location.pathname.startsWith('/servicos/precos') ||
                          /^\/servicos\/[^/]+$/.test(location.pathname)) &&
                        !location.pathname.startsWith('/servicos/precificacao')
                      );
                    }
                    if (item.path === '/servicos/precificacao') {
                      return location.pathname.startsWith('/servicos/precificacao') || location.pathname === '/precificacao';
                    }
                    if (item.path === '/configuracoes') {
                      return location.pathname === '/configuracoes';
                    }
                    return reactRouterActive;
                  };

                  const isBloqueado = Boolean(item.featureKey && !temFeature(item.featureKey));

                  return (
                    <NavLink
                      key={item.path}
                      to={item.path}
                      end={item.path === '/' || item.path === '/servicos' || item.path === '/configuracoes'}
                      className={({ isActive }) => {
                        const active = isItemActive(isActive);
                        return `relative flex items-center gap-3 px-6 py-2.5 min-h-[40px] font-sans text-[13.5px] transition-colors ${
                          active
                            ? 'text-amber-500 font-medium bg-graphite-700/40'
                            : isBloqueado
                            ? 'text-vapor-400/80 hover:text-vapor-200 hover:bg-graphite-700/10'
                            : 'text-vapor-400 hover:text-vapor-100 hover:bg-graphite-700/20'
                        }`;
                      }}
                    >
                      {({ isActive }) => {
                        const active = isItemActive(isActive);
                        return (
                          <>
                            {active && (
                              <div className="absolute left-0 top-0 bottom-0 w-[2.5px] bg-amber-500 shadow-[0_0_8px_rgba(245,158,11,0.6)]" />
                            )}
                            <item.icon size={18} className={active ? 'text-amber-500' : isBloqueado ? 'text-vapor-400/70' : 'text-vapor-400'} />
                            <span className="truncate flex-1">{item.label}</span>
                            {isBloqueado && (
                              <span title="Recurso exclusivo do Plano Pro">
                                <Lock size={12} className="text-amber-500/80 ml-auto shrink-0" />
                              </span>
                            )}
                          </>
                        );
                      }}
                    </NavLink>
                  );
                })}
              </div>
            </div>
          );
        })}
      </nav>

      {/* Footer com usuário e logout */}
      <div className="p-4 border-t border-graphite-600 flex items-center justify-between gap-2 bg-graphite-800/80">
        <Link
          to="/configuracoes?aba=perfil"
          title="Clique para editar seu perfil e nome"
          className="flex flex-col truncate group hover:opacity-90 transition-opacity min-w-0"
        >
          <span className="font-sans text-[13px] font-semibold text-vapor-100 group-hover:text-amber-400 transition-colors truncate">
            {profile?.nome || 'Usuário'}
          </span>
          <span className="font-sans text-[11px] text-vapor-400 truncate">
            {membership?.email || ''}
          </span>
        </Link>

        <button
          type="button"
          onClick={() => signOut()}
          title="Sair da conta"
          className="p-2 text-vapor-400 hover:text-flare-400 hover:bg-graphite-700 rounded transition-colors shrink-0"
        >
          <LogOut size={18} />
        </button>
      </div>
    </aside>
  );
};
