import React, { useEffect, useState, useMemo } from 'react';
import { useParams, Link } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { Card } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { CanvasAssinatura } from '../components/checkin/CanvasAssinatura';
import { Modal } from '../components/ui/Modal';
import {
  ShieldCheck,
  Clock,
  Check,
  Star,
  AlertTriangle,
  CheckCircle2,
  Phone,
  Calendar as CalendarIcon,
  Sparkles,
  PenTool,
  RefreshCw,
  Tag,
  FileText,
  Copy,
  Camera,
  User,
  UserX,
  Car
} from 'lucide-react';
import type { OrcamentoPublicoData, TipoNivelOrcamento } from '../types/orcamento';
import { SeletorHorarioPublico, type ItemAgendamentoPublico, type SlotHorarioPublico } from '../components/publico/SeletorHorarioPublico';
import { formatarData, formatarDataHora, montarTimestampLocal } from '../utils/datas';
import { formatarInformacaoTransbordo } from '../utils/transbordoUtils';
import { formatarMoeda, formatarCodigoProposta } from '../utils/formatters';
import { formatarDuracao } from '../utils/agenda';
import { formatarTelefoneWhatsapp } from '../utils/whatsapp';
import { getFotoPublicUrl } from '../utils/imagens';
import { gerarPDFOrcamento, type PDFOrcamentoNivelData } from '../utils/pdfOrcamento';
import { gerarQrCodeUrl } from '../utils/qrCodeSvg';
import {
  TERMO_RESPONSABILIDADE_PADRAO,
  gerarTermoDinamicoServicos,
  type ServicoParaTermo,
} from '../types/termos';
import { isNomeClienteValido, obterNomePreferencialPublico } from '../utils/orcamento';
import type { ResumoAvaliacoesPublicas } from '../utils/avaliacoes';
import { BlocoAvaliacoesPublicas } from '../components/publico/BlocoAvaliacoesPublicas';

const blobToDataUrl = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Falha ao processar imagem da assinatura.'));
    reader.readAsDataURL(blob);
  });

const shouldUpgradeShortName = (current: string, incoming: string): boolean => {
  const cur = current.trim();
  const inc = incoming.trim();
  if (!isNomeClienteValido(inc)) return false;
  if (!isNomeClienteValido(cur)) return true;
  return !cur.includes(' ') && inc.includes(' ') && inc.toLowerCase().startsWith(`${cur.toLowerCase()} `);
};

export const OrcamentoPublico: React.FC = () => {
  const { token } = useParams<{ token: string }>();

  const [data, setData] = useState<OrcamentoPublicoData | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [responding, setResponding] = useState<boolean>(false);
  const [escolhaSucesso, setEscolhaSucesso] = useState<string | null>(null);
  const [erroCarregamento, setErroCarregamento] = useState<string | null>(null);

  // Estados do Agendamento Online
  const [dataSelecionada, setDataSelecionada] = useState<string>('');
  const [horarioSelecionado, setHorarioSelecionado] = useState<string>('');
  const [slotSelecionadoObj, setSlotSelecionadoObj] = useState<SlotHorarioPublico | null>(null);
  const [transbordoAceito, setTransbordoAceito] = useState<boolean>(false);
  const [agendando, setAgendando] = useState<boolean>(false);
  const [erroAgendamento, setErroAgendamento] = useState<string | null>(null);
  const [copiadoPix, setCopiadoPix] = useState<boolean>(false);

  // Fotos públicas (somente carregadas quando incluir_fotos = true)
  const [fotosPublicas, setFotosPublicas] = useState<
    Array<{
      id: string;
      url: string;
      tipo: 'antes' | 'depois';
      descricao?: string;
      created_at?: string;
    }>
  >([]);
  const [avaliacoesOficina, setAvaliacoesOficina] = useState<ResumoAvaliacoesPublicas | null>(null);

  // Dados complementares para Opção B (quando orçamento foi criado sem cliente cadastrado)
  const [clienteNomePublico, setClienteNomePublico] = useState<string>('');
  const [clienteTelefonePublico, setClienteTelefonePublico] = useState<string>('');
  const [semCelularPublico, setSemCelularPublico] = useState<boolean>(false);
  const [veiculoModeloPublico, setVeiculoModeloPublico] = useState<string>('');
  const [veiculoPlacaPublico, setVeiculoPlacaPublico] = useState<string>('');

  // Reseta aceite do pernoite ao mudar data ou horario
  useEffect(() => {
    setTransbordoAceito(false);
  }, [dataSelecionada, horarioSelecionado]);

  const timestampInicioCalc = dataSelecionada && horarioSelecionado ? montarTimestampLocal(dataSelecionada, horarioSelecionado) : '';
  const infoTransbordoSelecionado = slotSelecionadoObj?.termino_previsto
    ? formatarInformacaoTransbordo(timestampInicioCalc, slotSelecionadoObj.termino_previsto)
    : null;
  const isTransbordoSlot = !!infoTransbordoSelecionado;

  // Estados de Assinatura Digital no Aceite
  const [showModalAceiteAssinatura, setShowModalAceiteAssinatura] = useState<boolean>(false);
  const [nivelPendenteAceite, setNivelPendenteAceite] = useState<TipoNivelOrcamento | null>(null);
  const [erroModalAssinatura, setErroModalAssinatura] = useState<string | null>(null);
  const [gerandoPDF, setGerandoPDF] = useState<boolean>(false);

  // Estados de Assinatura Digital de Alteração
  const [nomeAssinante, setNomeAssinante] = useState<string>('');
  const [assinando, setAssinando] = useState<boolean>(false);
  const [erroAssinaturaAlteracao, setErroAssinaturaAlteracao] = useState<string | null>(null);

  // Helper para sanitização e validação de token UUID
  const sanitizeToken = (t?: string): string => (t ?? '').trim();
  const isUuid = (t: string): boolean =>
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(t);

  const carregarFotosPublicas = async (tokenLimpo: string) => {
    try {
      const resp = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/evidencias-orcamento`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: import.meta.env.VITE_SUPABASE_ANON_KEY,
          Authorization: `Bearer ${import.meta.env.VITE_SUPABASE_ANON_KEY}`,
        },
        body: JSON.stringify({ token_publico: tokenLimpo }),
      });
      const res = await resp.json();
      if (res?.incluir_fotos && Array.isArray(res?.fotos)) {
        const formatadas = res.fotos
          .map((f: any) => ({
            id: String(f.id || Math.random()),
            url: f.foto_url || f.url,
            tipo: (f.tipo === 'depois' ? 'depois' : 'antes') as 'antes' | 'depois',
            descricao: f.descricao || undefined,
            created_at: f.created_at || undefined,
          }))
          .filter((f: any) => Boolean(f.url));
        setFotosPublicas(formatadas);
        return formatadas;
      }
      setFotosPublicas([]);
      return [];
    } catch {
      setFotosPublicas([]);
      return [];
    }
  };

  const fetchOrcamentoPublico = async () => {
    const tokenLimpo = sanitizeToken(token);
    if (!tokenLimpo || !isUuid(tokenLimpo)) {
      console.log('[OrcamentoPublico] token inválido ou ausente:', JSON.stringify(token), 'tipo:', typeof token);
      setLoading(false);
      return;
    }
    if (!data) {
      setLoading(true);
    }

    try {
      console.log('token:', JSON.stringify(tokenLimpo), 'tipo:', typeof tokenLimpo);
      setErroCarregamento(null);
      let resDataFinal: any = null;

      const { data: resData, error } = await supabase.rpc('orcamento_publico', {
        p_token: tokenLimpo,
      });

      if (!error && resData) {
        resDataFinal = resData;
      } else {
        if (error) {
          console.warn('[OrcamentoPublico] RPC orcamento_publico retornou erro, tentando fallback obter_orcamento_publico_por_token:', error);
        }
        const { data: fallbackData, error: fallbackError } = await supabase.rpc('obter_orcamento_publico_por_token', {
          p_token: tokenLimpo,
        });

        if (!fallbackError && fallbackData) {
          resDataFinal = fallbackData;
        } else if (error) {
          throw error;
        } else if (fallbackError) {
          throw fallbackError;
        }
      }

      if (resDataFinal) {
        const parsed = resDataFinal as OrcamentoPublicoData;
        setData(parsed);
        if (parsed.status === 'aprovado' && parsed.nivel_aprovado) {
          setEscolhaSucesso(parsed.nivel_aprovado);
        }
        const nomePreferencial = obterNomePreferencialPublico(parsed);
        if (nomePreferencial) {
          setNomeAssinante((prev) => (shouldUpgradeShortName(prev, nomePreferencial) ? nomePreferencial : prev));
        }
        if (parsed.tem_cliente_cadastrado === false) {
          if (nomePreferencial) {
            setClienteNomePublico((prev) => (shouldUpgradeShortName(prev, nomePreferencial) ? nomePreferencial : prev));
          }
          if (!semCelularPublico) {
            setClienteTelefonePublico((prev) => prev || parsed.cliente_telefone_avulso || parsed.cliente_telefone || '');
          }
          setVeiculoModeloPublico((prev) => prev || parsed.veiculo_descricao_avulsa || '');
        }
        if (parsed.incluir_fotos) {
          void carregarFotosPublicas(tokenLimpo);
        } else {
          setFotosPublicas([]);
        }

        // Carrega provas sociais verificadas priorizando os serviços presentes neste orçamento
        const tenantIdOrc = (parsed as any).tenant_id || (parsed.oficina as any)?.id;
        if (tenantIdOrc) {
          const servicoIdsOrc = Array.from(
            new Set(
              (parsed.niveis || [])
                .flatMap((n: any) => (n.itens || []).map((i: any) => i.servico_id))
                .filter(Boolean)
            )
          );
          void supabase
            .rpc('obter_avaliacoes_publicas_oficina', {
              p_tenant_id: tenantIdOrc,
              p_servico_ids: servicoIdsOrc.length > 0 ? servicoIdsOrc : null,
              p_limite: 6,
            })
            .then(({ data: avData }) => {
              if (avData) setAvaliacoesOficina(avData as ResumoAvaliacoesPublicas);
            });
        }
      }
    } catch (err: any) {
      console.error('[OrcamentoPublico] Erro ao carregar orçamento:', err?.message || err, err?.details, err?.hint || '');
      setErroCarregamento(err?.message || 'Erro ao carregar o orçamento. Verifique se as migrações estão aplicadas.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchOrcamentoPublico();
  }, [token]);

  // Inicia ou recusa a resposta do orçamento
  const handleResponder = async (nivel: TipoNivelOrcamento, aceite: boolean) => {
    const tokenLimpo = sanitizeToken(token);
    if (!tokenLimpo || !isUuid(tokenLimpo) || responding) return;

    if (aceite) {
      // Abre modal para coletar assinatura e nome antes de aprovar
      setErroModalAssinatura(null);
      if (!isNomeClienteValido(nomeAssinante) && isNomeClienteValido(clienteNomePublico)) {
        setNomeAssinante(clienteNomePublico.trim());
      }
      setNivelPendenteAceite(nivel);
      setShowModalAceiteAssinatura(true);
      return;
    }

    // Se recusou, envia recusa direta
    setResponding(true);
    try {
      const { error } = await supabase.rpc('responder_orcamento', {
        p_token: tokenLimpo,
        p_nivel: nivel,
        p_aceite: false,
      });
      if (error) throw error;
      await fetchOrcamentoPublico();
    } catch (err: any) {
      console.error('[OrcamentoPublico] Erro ao recusar orçamento:', err);
      setErroAgendamento(err.message || 'Erro ao processar recusa. Tente novamente.');
    } finally {
      setResponding(false);
    }
  };

  // Confirmação com Assinatura Digital do Aceite do Orçamento
  const handleConfirmarAceiteComAssinatura = async (blob: Blob) => {
    const tokenLimpo = sanitizeToken(token);
    if (!tokenLimpo || !isUuid(tokenLimpo) || !nivelPendenteAceite) return;

    const nomeDigitado = nomeAssinante.trim();
    const nomeFallback = [
      clienteNomePublico,
      data?.cliente_nome,
      data?.cliente_nome_avulso,
      data?.assinatura_nome,
      data?.cliente_primeiro_nome,
    ].find((n) => isNomeClienteValido(n));

    if (data?.tem_cliente_cadastrado === false && !isNomeClienteValido(nomeDigitado)) {
      setErroModalAssinatura('Informe seu nome completo acima antes de confirmar a assinatura.');
      return;
    }

    const nomeParaAssinar = isNomeClienteValido(nomeDigitado)
      ? nomeDigitado
      : nomeFallback?.trim() || 'Cliente';

    setErroModalAssinatura(null);
    setResponding(true);

    try {
      const base64data = await blobToDataUrl(blob);

      const { error } = await supabase.rpc('responder_orcamento', {
        p_token: tokenLimpo,
        p_nivel: nivelPendenteAceite,
        p_aceite: true,
        p_assinatura_base64: base64data,
        p_nome_assinante: nomeParaAssinar,
      });

      if (error) throw error;

      const nomeCapturado = isNomeClienteValido(nomeParaAssinar) ? nomeParaAssinar : '';
      if (nomeCapturado) {
        setNomeAssinante(nomeCapturado);
        if (data?.tem_cliente_cadastrado === false) {
          setClienteNomePublico((prev) => (shouldUpgradeShortName(prev, nomeCapturado) ? nomeCapturado : prev));
        }
        setData((prev) =>
          prev
            ? {
                ...prev,
                assinatura_nome: nomeCapturado,
                cliente_nome_avulso:
                  prev.tem_cliente_cadastrado === false &&
                  shouldUpgradeShortName(prev.cliente_nome_avulso || '', nomeCapturado)
                    ? nomeCapturado
                    : prev.cliente_nome_avulso,
                cliente_primeiro_nome: !isNomeClienteValido(prev.cliente_primeiro_nome)
                  ? nomeCapturado.split(/\s+/)[0]
                  : prev.cliente_primeiro_nome,
              }
            : prev
        );
      }

      // Se o cliente já tinha selecionado data e horário no calendário, conclui o agendamento se dados estiverem válidos
      if (dataSelecionada && horarioSelecionado) {
        if (isTransbordoSlot && !transbordoAceito) {
          setErroAgendamento('Você precisa aceitar os termos de permanência do veículo para continuar.');
          return;
        }
        const nomeFinalAgend = (
          clienteNomePublico.trim() ||
          nomeCapturado ||
          data?.cliente_nome_avulso ||
          ''
        ).trim();
        const telFinalAgend = semCelularPublico
          ? ''
          : (clienteTelefonePublico.trim() || data?.cliente_telefone_avulso || data?.cliente_telefone || '').trim();
        const podeAgendarAgora =
          data?.tem_cliente_cadastrado !== false ||
          (isNomeClienteValido(nomeFinalAgend) && (semCelularPublico || telFinalAgend.replace(/\D/g, '').length >= 8));

        if (podeAgendarAgora) {
          const inicioIso = montarTimestampLocal(dataSelecionada, horarioSelecionado);
          const { error: agErr } = await supabase.rpc('agendar_orcamento_publico', {
            p_token: tokenLimpo,
            p_inicio: inicioIso,
            p_transbordo_aceito: isTransbordoSlot ? transbordoAceito : false,
            p_user_agent: typeof navigator !== 'undefined' ? navigator.userAgent : null,
            p_ip: null,
            p_cliente_nome: data?.tem_cliente_cadastrado === false ? nomeFinalAgend : null,
            p_cliente_telefone: data?.tem_cliente_cadastrado === false ? telFinalAgend : null,
            p_veiculo_modelo:
              data?.tem_cliente_cadastrado === false
                ? veiculoModeloPublico.trim() || data?.veiculo_descricao_avulsa || null
                : null,
            p_veiculo_placa:
              data?.tem_cliente_cadastrado === false
                ? veiculoPlacaPublico.trim().toUpperCase() || null
                : null,
          });
          if (agErr) {
            setErroAgendamento(agErr.message || 'Erro ao concluir o agendamento.');
          }
        }
      }

      setEscolhaSucesso(nivelPendenteAceite);
      setShowModalAceiteAssinatura(false);
      setNivelPendenteAceite(null);
      await fetchOrcamentoPublico();
    } catch (err: any) {
      console.error('[OrcamentoPublico] Erro ao confirmar aceite com assinatura:', err);
      const msgErro = err?.message || 'Erro ao confirmar aceite. Tente novamente.';
      setErroModalAssinatura(msgErro);
      setErroAgendamento(msgErro);
    } finally {
      setResponding(false);
    }
  };

  // Texto de responsabilidade com cláusulas técnicas dinâmicas dos serviços da proposta
  const textoResponsabilidadeExibir = useMemo(() => {
    const raw = data?.termo_responsabilidade?.trim();
    if (raw && raw !== TERMO_RESPONSABILIDADE_PADRAO.trim() && raw.includes('CONDIÇÕES TÉCNICAS E RISCOS ESPECÍFICOS')) {
      return raw;
    }

    if (data?.niveis && data.niveis.length > 0) {
      const servicos: ServicoParaTermo[] = [];
      const nomesVistos = new Set<string>();
      data.niveis.forEach((n) => {
        (n.itens || []).forEach((it: any) => {
          const nome = it.servico_nome || it.servico?.nome;
          if (nome && !nomesVistos.has(nome.toLowerCase())) {
            nomesVistos.add(nome.toLowerCase());
            servicos.push({ nome, grupo: it.servico?.grupo, riscos_especificos_padrao: null });
          }
        });
      });

      if (servicos.length > 0) {
        const modeloExibir = data.veiculo?.modelo || data.veiculo_descricao_avulsa || 'Veículo';
        const veicStr = `${modeloExibir}${data.veiculo?.marca ? ` (${data.veiculo.marca})` : ''} - Placa: ${data.veiculo?.placa || 'N/I'}`;
        const dinamico = gerarTermoDinamicoServicos(servicos, {
          nomeEmpresa: data.oficina?.razao_social || data.oficina?.nome || 'Oficina Especializada',
          prazoGarantia: `${data.garantia_meses || 3} meses`,
          servicoContratado: servicos.map((s) => s.nome).join(', '),
          clienteNome: obterNomePreferencialPublico(data),
          clienteCpf: data.cliente_documento || '',
          veiculoPlaca: veicStr,
          data: data.enviado_em ? formatarData(data.enviado_em) : new Date().toLocaleDateString('pt-BR'),
        });
        if (dinamico && dinamico.includes('CONDIÇÕES TÉCNICAS E RISCOS ESPECÍFICOS')) {
          return dinamico;
        }
      }
    }

    return raw || TERMO_RESPONSABILIDADE_PADRAO;
  }, [data]);

  // Gerar PDF do Orçamento
  const handleGerarPDF = async () => {
    if (!data) return;
    setGerandoPDF(true);
    try {
      const isSimples = data.modo_orcamento === 'simples' || (data.niveis && data.niveis.length === 1);
      const niveisOrig = data.niveis || [];
      const niveisFiltrados = isSimples
        ? (niveisOrig.filter((n) => n.nivel === 'essencial').length > 0
            ? niveisOrig.filter((n) => n.nivel === 'essencial')
            : [niveisOrig[0]])
        : niveisOrig;

      const niveisFormatados: PDFOrcamentoNivelData[] = niveisFiltrados.map((n) => ({
        nivel: n.nivel,
        titulo: isSimples && (!n.titulo || n.titulo.toLowerCase() === 'essencial') ? 'Proposta de Serviços' : n.titulo,
        descricao: n.descricao,
        valor_total: n.valor_total,
        valor_original: n.valor_original,
        duracao_total: n.duracao_total,
        destaque: isSimples ? false : n.destaque,
        itens: (n.itens || []).map((i: any) => ({
          servico_nome: i.servico_nome || 'Serviço',
          servico_descricao: i.servico_descricao,
          preco: i.preco !== undefined && i.preco !== null ? Number(i.preco) : 0,
          duracao_minutos: i.duracao_minutos,
        })),
      }));

      const hasResp = Boolean(data.incluir_termo_responsabilidade ?? data.incluir_termos ?? false);
      const hasGar = Boolean(data.incluir_termo_garantia ?? data.incluir_termos ?? false);
      const hasRisco = hasResp && Boolean(data.incluir_termo_risco);
      const hasFotos = Boolean(data.incluir_fotos);
      let fotosParaPdf = fotosPublicas;
      if (hasFotos && fotosParaPdf.length === 0) {
        const tokenLimpo = sanitizeToken(token);
        if (tokenLimpo && isUuid(tokenLimpo)) {
          fotosParaPdf = await carregarFotosPublicas(tokenLimpo);
        }
      }

      await gerarPDFOrcamento({
        id: String(data.numero || 'orcamento'),
        numero: data.numero,
        numero_os: data.numero_os,
        status: data.status,
        modo_orcamento: data.modo_orcamento || (isSimples ? 'simples' : '3_niveis'),
        nivel_aprovado: data.nivel_aprovado,
        enviado_em: data.enviado_em,
        validade_dias: data.validade_dias,
        data_validade_limite: data.data_validade_limite,
        observacoes: data.observacoes,
        clienteNome: (data as any)?.cliente_nome || data.cliente_nome_avulso || data.cliente_primeiro_nome || 'Cliente',
        clienteTelefone: data.cliente_telefone || data.cliente_telefone_avulso || undefined,
        veiculoModelo: data.veiculo?.modelo || data.veiculo_descricao_avulsa || undefined,
        veiculoMarca: data.veiculo?.marca,
        veiculoPlaca: data.veiculo?.placa,
        veiculoCor: data.veiculo?.cor || null,
        veiculoAno: (data.veiculo as any)?.ano,
        oficinaNome: data.oficina?.nome || 'Oficina',
        oficinaRazaoSocial: data.oficina?.razao_social,
        oficinaDocumento: data.oficina?.documento,
        oficinaDocumentoTipo: data.oficina?.documento_tipo as any,
        oficinaTelefone: data.oficina?.telefone,
        oficinaCidadeUF: data.oficina?.cidade ? `${data.oficina.cidade}/${data.oficina.uf || ''}` : undefined,
        oficinaLogoUrl: getFotoPublicUrl(data.oficina?.logo_path) || data.oficina?.logo_url,
        assinaturaUrl: data.assinatura_url,
        assinaturaNome: data.assinatura_nome,
        assinaturaData: data.assinatura_data,
        desconto: data.desconto,
        niveis: niveisFormatados,
        planoCodigo: (data.oficina as any)?.plano || undefined,
        pdfCorPrimaria: (data.oficina as any)?.pdf_cor_primaria || undefined,
        pdfCorFundoCabecalho: (data.oficina as any)?.pdf_cor_fundo_cabecalho || undefined,
        pdfCorTextoCabecalho: (data.oficina as any)?.pdf_cor_texto_cabecalho || undefined,
        pdfCorFundoSecoes: (data.oficina as any)?.pdf_cor_fundo_secoes || undefined,
        pdfCorTextoSecoes: (data.oficina as any)?.pdf_cor_texto_secoes || undefined,
        pdfSubtituloCabecalho: (data.oficina as any)?.pdf_subtitulo_cabecalho || undefined,
        pdfTextoObservacoesOrcamento: data.oficina?.pdf_texto_observacoes_orcamento || undefined,
        pdfTextoRodape: (data.oficina as any)?.pdf_texto_rodape || undefined,
        pdfOcultarMarcaDagua: (data.oficina as any)?.pdf_ocultar_marca_dagua ?? undefined,
        incluirFotos: hasFotos,
        fotos: hasFotos ? fotosParaPdf : undefined,
        incluirTermos: hasResp || hasGar,
        incluirTermoResponsabilidade: hasResp,
        incluirTermoGarantia: hasGar,
        garantiaMeses: data.garantia_meses,
        incluirTermoRisco: hasRisco,
        termoRiscoServico: data.termo_risco_servico,
        termoRiscoObservacoes: data.termo_risco_observacoes,
        termoRiscoTexto: data.termo_risco_texto,
        clienteCpfCnpj: data.cliente_documento,
        termoResponsabilidade: hasResp ? textoResponsabilidadeExibir : undefined,
        termosGarantia: hasGar ? (data.termo_garantia?.conteudo || undefined) : undefined,
      });
    } catch (err: any) {
      console.error('[OrcamentoPublico] Erro ao gerar PDF:', err);
    } finally {
      setGerandoPDF(false);
    }
  };

  // Executa o agendamento final pelo cliente
  const handleConfirmarAgendamento = async () => {
    const tokenLimpo = sanitizeToken(token);
    if (!tokenLimpo || !isUuid(tokenLimpo) || !dataSelecionada || !horarioSelecionado || agendando) return;

    if (isTransbordoSlot && !transbordoAceito) {
      setErroAgendamento('Você precisa aceitar os termos de permanência do veículo na oficina para continuar.');
      return;
    }

    // Opção B: se o orçamento foi criado sem cliente cadastrado, exige Nome e (WhatsApp ou confirmação de que não possui celular)
    if (data?.tem_cliente_cadastrado === false) {
      const nomeTrim = clienteNomePublico.trim();
      const telDigitos = clienteTelefonePublico.replace(/\D/g, '');
      if (nomeTrim.length < 2) {
        setErroAgendamento('Informe seu nome completo para concluir o agendamento.');
        return;
      }
      if (!semCelularPublico && telDigitos.length < 8) {
        setErroAgendamento('Informe um WhatsApp ou telefone válido (com DDD) ou marque que não possui celular.');
        return;
      }
      if (!nomeAssinante.trim()) {
        setNomeAssinante(nomeTrim);
      }
    }

    // Se o orçamento ainda não possui assinatura registrada no banco, exige a assinatura primeiro!
    if (!data?.assinatura_url) {
      setErroModalAssinatura(null);
      if (data?.tem_cliente_cadastrado === false && isNomeClienteValido(clienteNomePublico) && shouldUpgradeShortName(nomeAssinante, clienteNomePublico)) {
        setNomeAssinante(clienteNomePublico.trim());
      }
      setNivelPendenteAceite(data?.nivel_aprovado || 'recomendado');
      setShowModalAceiteAssinatura(true);
      return;
    }

    setAgendando(true);
    setErroAgendamento(null);

    try {
      const inicioIso = montarTimestampLocal(dataSelecionada, horarioSelecionado);

      const { error } = await supabase.rpc('agendar_orcamento_publico', {
        p_token: tokenLimpo,
        p_inicio: inicioIso,
        p_transbordo_aceito: isTransbordoSlot ? transbordoAceito : false,
        p_user_agent: typeof navigator !== 'undefined' ? navigator.userAgent : null,
        p_ip: null,
        p_cliente_nome: data?.tem_cliente_cadastrado === false ? clienteNomePublico.trim() : null,
        p_cliente_telefone: data?.tem_cliente_cadastrado === false ? (semCelularPublico ? '' : clienteTelefonePublico.trim()) : null,
        p_veiculo_modelo: data?.tem_cliente_cadastrado === false ? (veiculoModeloPublico.trim() || null) : null,
        p_veiculo_placa: data?.tem_cliente_cadastrado === false ? (veiculoPlacaPublico.trim().toUpperCase() || null) : null,
      });

      if (error) throw error;

      await fetchOrcamentoPublico();
    } catch (err: any) {
      console.error('[OrcamentoPublico] Erro ao agendar horário:', err);
      setErroAgendamento(err.message || 'Não foi possível concluir o agendamento. Escolha outro horário.');
    } finally {
      setAgendando(false);
    }
  };

  const handleCopiarPix = (pixPayload?: string) => {
    if (!pixPayload) return;
    navigator.clipboard.writeText(pixPayload);
    setCopiadoPix(true);
    setTimeout(() => setCopiadoPix(false), 3000);
  };

  // Executa a confirmação por assinatura digital de alteração do orçamento
  const handleSalvarAssinaturaAlteracao = async (blob: Blob) => {
    const tokenLimpo = sanitizeToken(token);
    if (!tokenLimpo || !isUuid(tokenLimpo)) return;

    const nomeDigitado = nomeAssinante.trim();
    if (data?.tem_cliente_cadastrado === false && !isNomeClienteValido(nomeDigitado)) {
      setErroAssinaturaAlteracao('Informe seu nome completo antes de confirmar a assinatura.');
      return;
    }

    const fallbackNome = [
      data?.cliente_nome,
      data?.cliente_nome_avulso,
      data?.assinatura_nome,
      data?.cliente_primeiro_nome,
    ].find((n) => isNomeClienteValido(n));

    const nomeFinalAssinante = isNomeClienteValido(nomeDigitado)
      ? nomeDigitado
      : fallbackNome?.trim() || 'Cliente';

    setErroAssinaturaAlteracao(null);
    setAssinando(true);

    try {
      const base64data = await blobToDataUrl(blob);
      const { error } = await supabase.rpc('confirmar_alteracao_orcamento', {
        p_token: tokenLimpo,
        p_assinatura_base64: base64data,
        p_nome_assinante: nomeFinalAssinante,
      });

      if (error) throw error;

      if (data?.tem_cliente_cadastrado === false && isNomeClienteValido(nomeFinalAssinante)) {
        setClienteNomePublico((prev) =>
          shouldUpgradeShortName(prev, nomeFinalAssinante) ? nomeFinalAssinante : prev
        );
      }

      await fetchOrcamentoPublico();
    } catch (err: any) {
      console.error('[OrcamentoPublico] Erro ao assinar alteração:', err);
      setErroAssinaturaAlteracao('Erro ao confirmar assinatura: ' + (err.message || 'Tente novamente.'));
    } finally {
      setAssinando(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-graphite-950 text-vapor-100 flex flex-col items-center justify-center p-4">
        <div className="w-12 h-12 border-4 border-amber-500 border-t-transparent rounded-full animate-spin mb-4" />
        <p className="font-sans text-[14px] text-vapor-300">Carregando proposta...</p>
      </div>
    );
  }

  if (!data || data.erro) {
    return (
      <div className="min-h-screen bg-graphite-950 text-vapor-100 flex flex-col items-center justify-center p-4">
        <Card className="p-6 max-w-md w-full bg-graphite-900 border-graphite-800 text-center flex flex-col items-center gap-4">
          <AlertTriangle size={48} className="text-amber-500" />
          <h2 className="font-display text-[20px] uppercase tracking-wide text-vapor-100">
            Orçamento não encontrado
          </h2>
          <p className="font-sans text-[14px] text-vapor-400">
            O link pode ter expirado ou estar incorreto. Verifique o endereço recebido com a oficina.
          </p>
          {erroCarregamento && (
            <div className="w-full text-left bg-rose-500/10 border border-rose-500/20 rounded-xl p-3 text-xs text-rose-300">
              <span className="font-bold block mb-1">Aviso técnico da consulta:</span>
              <span className="font-mono text-[11px] break-all">{erroCarregamento}</span>
            </div>
          )}
          <Button
            tone="graphite"
            size="sm"
            onClick={fetchOrcamentoPublico}
            className="mt-1"
          >
            Tentar novamente
          </Button>
        </Card>
      </div>
    );
  }

  const isExpirado = data.status === 'expirado';
  const isAprovado = data.status === 'aprovado' || escolhaSucesso !== null;
  const isRecusado = data.status === 'recusado' && !isAprovado;
  const isAgendado = !!data.agendamento && data.agendamento.status !== 'cancelado';
  const agendamentoStatus = data.agendamento?.status;
  const isAgendamentoNaoCompareceu = isAgendado && agendamentoStatus === 'nao_compareceu';
  const isAgendamentoConcluido = isAgendado && agendamentoStatus === 'concluido';
  const isAgendamentoEmAndamento = isAgendado && agendamentoStatus === 'em_andamento';
  const isAgendamentoAguardandoSinal = isAgendado && agendamentoStatus === 'aguardando_confirmacao';

  const nomePreferencialPublico = obterNomePreferencialPublico(data);
  const primeiroNomeSaudacao =
    data.tem_cliente_cadastrado && isNomeClienteValido(data.cliente_primeiro_nome)
      ? data.cliente_primeiro_nome!.trim()
      : isNomeClienteValido(nomePreferencialPublico)
        ? nomePreferencialPublico.split(/\s+/)[0]
        : '';

  // Permite responder OU TROCAR de pacote enquanto o agendamento NÃO estiver finalizado
  const podeTrocarOuResponder = !isExpirado && !isRecusado && !isAgendado;

  const logoUrlResolved = getFotoPublicUrl(data.oficina?.logo_path) || data.oficina?.logo_url;

  // Busca dados do nível aprovado
  const nivelAprovadoObj = (data.niveis || []).find(
    (n) => n.nivel === (data.nivel_aprovado || escolhaSucesso)
  );

  return (
    <div className="min-h-screen bg-graphite-950 text-vapor-100 flex flex-col items-center pb-16 px-4 pt-6 max-w-full overflow-x-hidden">
      <div className="max-w-4xl w-full flex flex-col gap-6">
        {/* CABEÇALHO DA OFICINA */}
        <div className="bg-graphite-900 border border-graphite-800 rounded-2xl p-5 flex flex-col sm:flex-row items-center justify-between gap-4 shadow-xl">
          <div className="flex items-center gap-3.5">
            {logoUrlResolved ? (
              <img
                src={logoUrlResolved}
                alt={data.oficina.nome}
                className="w-14 h-14 rounded-xl object-cover border border-graphite-700 shrink-0"
              />
            ) : (
              <div className="w-14 h-14 bg-amber-500/10 border border-amber-500/30 rounded-xl flex items-center justify-center text-amber-400 font-display text-[22px] font-bold shrink-0">
                {data.oficina.nome.substring(0, 2).toUpperCase()}
              </div>
            )}

            <div className="flex flex-col text-center sm:text-left">
              <h1 className="font-display text-[20px] sm:text-[24px] uppercase tracking-wide text-vapor-100">
                {data.oficina.nome}
              </h1>
              <span className="font-sans text-[13px] text-vapor-400 flex items-center justify-center sm:justify-start gap-1.5">
                <ShieldCheck size={14} className="text-emerald-400" />
                Estúdio Especializado de Detalhamento
                {data.oficina.cidade && ` • ${data.oficina.cidade}/${data.oficina.uf}`}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap justify-center sm:justify-end">
            <Button
              tone="graphite"
              size="sm"
              onClick={handleGerarPDF}
              loading={gerandoPDF}
              className="flex items-center gap-2 min-h-[48px] px-4 rounded-xl"
            >
              <FileText size={16} className="text-amber-400" />
              <span>Baixar PDF</span>
            </Button>

            {data.oficina.telefone && (
              <a
                href={`https://api.whatsapp.com/send?phone=55${data.oficina.telefone.replace(/\D/g, '')}`}
                target="_blank"
                rel="noreferrer"
                className="flex items-center gap-2 bg-graphite-800 hover:bg-graphite-700 text-vapor-200 border border-graphite-700 px-4 py-2.5 rounded-xl font-sans text-[13px] transition-colors min-h-[48px]"
              >
                <Phone size={15} className="text-emerald-400" />
                <span>Falar com a oficina</span>
              </a>
            )}
          </div>
        </div>

        {/* SAUDAÇÃO E INFORMAÇÕES DO VEÍCULO */}
        <div className="flex flex-col gap-2 text-center sm:text-left">
          <h2 className="font-display text-[24px] sm:text-[30px] uppercase tracking-wide text-vapor-100">
            Olá{primeiroNomeSaudacao ? (
              <>, <span className="text-amber-400">{primeiroNomeSaudacao}</span></>
            ) : null}!
          </h2>
          <p className="font-sans text-[15px] text-vapor-300">
            {(data.modo_orcamento === 'simples' || (data.niveis && data.niveis.length === 1))
              ? 'Preparamos uma proposta exclusiva para o seu '
              : 'Preparamos três opções exclusivas para o seu '}
            <strong className="text-vapor-100">
              {data.veiculo
                ? `${data.veiculo.modelo || 'veículo'}${data.veiculo.placa ? ` (${data.veiculo.placa})` : ''}${data.veiculo.cor ? ` • Cor: ${data.veiculo.cor}` : ''}`
                : (data.veiculo_descricao_avulsa || 'veículo')}
            </strong>.
          </p>

          {/* BADGES DE STATUS / VALIDADE / CÓDIGO DA PROPOSTA / DESCONTO */}
          <div className="flex items-center gap-3 justify-center sm:justify-start mt-1 flex-wrap">
            <span className={`font-mono text-[12px] font-bold px-3 py-1 rounded-lg border ${data.numero_os ? 'bg-cyan-500/10 text-cyan-400 border-cyan-500/30' : 'bg-amber-500/10 text-amber-400 border-amber-500/30'}`}>
              {formatarCodigoProposta(data)}
            </span>

            {data.data_validade_limite && (
              <span className="font-mono text-[12px] text-vapor-400 bg-graphite-900 border border-graphite-800 px-3 py-1 rounded-lg flex items-center gap-1.5">
                <CalendarIcon size={13} className="text-amber-500" />
                Válido até {formatarData(data.data_validade_limite)}
              </span>
            )}

            {data.desconto && (
              <span className="font-mono text-[12px] text-amber-300 bg-amber-500/10 border border-amber-500/30 px-3 py-1 rounded-lg flex items-center gap-1.5 font-bold">
                <Tag size={13} className="text-amber-400 shrink-0" />
                Desconto Concedido:{' '}
                {data.desconto.tipo === 'porcentagem'
                  ? `${data.desconto.valor}% OFF`
                  : formatarMoeda(data.desconto.valor)}
                {data.desconto.cupom_codigo && ` (${data.desconto.cupom_codigo})`}
              </span>
            )}

            {isExpirado && (
              <Badge tone="rose">Proposta Expirada</Badge>
            )}

            {isAprovado && !isAgendado && (
              <Badge tone="emerald">Opção Selecionada (Pendente de Agendamento)</Badge>
            )}

            {isAgendado && (
              isAgendamentoNaoCompareceu ? (
                <Badge tone="flare">Agendamento: Não Compareceu</Badge>
              ) : isAgendamentoConcluido ? (
                <Badge tone="emerald">Serviço Concluído</Badge>
              ) : isAgendamentoEmAndamento ? (
                <Badge tone="amber">Atendimento em Andamento</Badge>
              ) : isAgendamentoAguardandoSinal ? (
                <Badge tone="amber">Agendamento Solicitado (Aguardando Sinal)</Badge>
              ) : (
                <Badge tone="emerald">Agendamento Confirmado</Badge>
              )
            )}
          </div>
        </div>

        {/* SEÇÃO DE CONFIRMAÇÃO DE ALTERAÇÃO DO ORÇAMENTO PELA OFICINA (COM ASSINATURA DIGITAL) */}
        {data.alteracao_pendente && (
          <Card className="p-6 bg-graphite-900 border-2 border-amber-500 rounded-2xl flex flex-col gap-6 shadow-2xl">
            <div className="flex flex-col gap-1 border-b border-graphite-800 pb-4">
              <div className="flex items-center gap-2 text-amber-400 font-mono text-[12px] uppercase font-bold tracking-wider">
                <PenTool size={16} />
                <span>Assinatura Digital Solicitada</span>
              </div>
              <h3 className="font-display text-[22px] text-vapor-100 uppercase tracking-wide">
                Confirmação de Atualização de Orçamento
              </h3>
              <p className="font-sans text-[14px] text-vapor-300">
                A oficina realizou uma atualização nos serviços ou valores deste orçamento. Por favor, revise as informações abaixo e faça sua assinatura digital para validar o novo acordo.
              </p>
            </div>

            {/* DETALHES DA ALTERAÇÃO */}
            {data.alteracao_historico && data.alteracao_historico.length > 0 && (
              <div className="bg-graphite-950 p-4 rounded-xl border border-graphite-800 flex flex-col gap-3">
                <span className="font-mono text-[11px] text-vapor-400 uppercase tracking-wider font-bold">
                  Resumo da Atualização:
                </span>
                {data.alteracao_historico.slice(-1).map((hist, idx) => (
                  <div key={idx} className="flex flex-col gap-1 font-sans text-[14px]">
                    <div className="flex items-center justify-between">
                      <span className="text-vapor-200 font-bold">{hist.titulo_nivel}</span>
                      <span className="font-mono text-amber-400 font-bold text-[16px]">
                        {formatarMoeda(hist.valor_total)}
                      </span>
                    </div>
                    {hist.motivo && (
                      <p className="text-[13px] text-vapor-400 italic bg-graphite-900/60 p-2.5 rounded-lg border border-graphite-800 mt-1">
                        "{hist.motivo}"
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* FORMULÁRIO DE ASSINATURA DIGITAL */}
            <div className="flex flex-col gap-4">
              <div className="flex flex-col gap-1.5">
                <label className="font-sans text-[13px] font-bold text-vapor-200">
                  Nome Completo do Assinante: <span className="text-amber-400">*</span>
                </label>
                <input
                  type="text"
                  value={nomeAssinante}
                  onChange={(e) => {
                    setNomeAssinante(e.target.value);
                    if (erroAssinaturaAlteracao) setErroAssinaturaAlteracao(null);
                  }}
                  placeholder="Digite seu nome completo"
                  className="w-full bg-graphite-950 border border-graphite-700 rounded-xl px-4 py-3 text-vapor-100 font-sans text-[14px] focus:outline-none focus:border-amber-500 min-h-[48px]"
                />
              </div>

              {erroAssinaturaAlteracao && (
                <div className="p-3 bg-rose-500/10 border border-rose-500/30 rounded-lg text-rose-300 font-sans text-[13px] flex items-center gap-2">
                  <AlertTriangle size={16} className="shrink-0 text-rose-400" />
                  <span>{erroAssinaturaAlteracao}</span>
                </div>
              )}

              <div className="flex flex-col gap-2">
                <label className="font-sans text-[13px] font-bold text-vapor-200 flex items-center gap-1.5">
                  <PenTool size={14} className="text-amber-400" />
                  <span>Desenhe sua assinatura digital na caixa abaixo:</span>
                </label>
                <CanvasAssinatura
                  onSaveSignature={handleSalvarAssinaturaAlteracao}
                  disabled={assinando}
                />
              </div>
            </div>
          </Card>
        )}

        {/* MENSAGEM DE AGENDAMENTO CONCLUÍDO / NÃO COMPARECEU E SINAL PIX */}
        {isAprovado && isAgendado && data.agendamento && (
          isAgendamentoNaoCompareceu ? (
            <Card className="p-6 bg-graphite-900 border-2 border-flare-500/50 rounded-2xl flex flex-col items-center text-center gap-4 shadow-2xl">
              <div className="w-16 h-16 bg-flare-500/10 border border-flare-500/30 rounded-full flex items-center justify-center text-flare-400">
                <UserX size={36} />
              </div>

              <div className="space-y-1">
                <h3 className="font-display text-[22px] text-vapor-100 uppercase tracking-wide">
                  Comparecimento Não Registrado
                </h3>
                <p className="font-sans text-[14px] text-vapor-300">
                  OS <strong className="text-amber-400 font-mono">#{data.agendamento.numero_os}</strong> · {data.oficina.nome}
                </p>
              </div>

              <div className="w-full bg-graphite-950 p-4 rounded-xl border border-graphite-800 text-left space-y-2 font-sans text-[13px] text-vapor-300">
                <div className="flex justify-between gap-3">
                  <span className="text-vapor-400">Horário Previsto:</span>
                  <span className="text-flare-400 font-bold font-mono">{formatarDataHora(data.agendamento.inicio)}</span>
                </div>
                <p className="text-[12.5px] text-vapor-400 leading-relaxed border-t border-graphite-800/80 pt-2">
                  Não identificamos sua chegada no horário marcado e a vaga anterior foi liberada na agenda. Entre em contato com a oficina abaixo se desejar reagendar seu atendimento.
                </p>
              </div>

              {data.oficina.telefone && (
                <a
                  href={`https://wa.me/${formatarTelefoneWhatsapp(data.oficina.telefone) || data.oficina.telefone.replace(/\D/g, '')}?text=${encodeURIComponent(
                    `Olá! Não consegui comparecer ao agendamento da proposta (OS #${data.agendamento.numero_os}) em ${formatarDataHora(data.agendamento.inicio)} e gostaria de reagendar um novo horário.`
                  )}`}
                  target="_blank"
                  rel="noreferrer"
                  className="w-full py-3.5 bg-amber-500 hover:bg-amber-400 text-graphite-950 font-bold rounded-xl flex items-center justify-center gap-2 transition shadow-lg text-[15px] min-h-[48px]"
                >
                  <Phone size={18} /> Solicitar Novo Horário no WhatsApp
                </a>
              )}
            </Card>
          ) : (
            <Card className="p-6 bg-graphite-900 border-2 border-emerald-500/50 rounded-2xl flex flex-col items-center text-center gap-4 shadow-2xl">
              <div className="w-16 h-16 bg-emerald-500/10 border border-emerald-500/30 rounded-full flex items-center justify-center text-emerald-400">
                <CheckCircle2 size={36} />
              </div>

              <div className="space-y-1">
                <h3 className="font-display text-[22px] text-vapor-100 uppercase tracking-wide">
                  {isAgendamentoConcluido
                    ? 'Serviço Concluído!'
                    : isAgendamentoEmAndamento
                      ? 'Atendimento em Andamento'
                      : data.agendamento.sinal?.ativo && (data.agendamento.sinal.valor || 0) > 0 && isAgendamentoAguardandoSinal
                        ? 'Agendamento Solicitado - Aguardando Sinal'
                        : 'Agendamento Confirmado!'}
                </h3>
                <p className="font-sans text-[14px] text-vapor-300">
                  OS <strong className="text-amber-400 font-mono">#{data.agendamento.numero_os}</strong> · {data.oficina.nome}
                </p>
              </div>

              <div className="w-full bg-graphite-950 p-4 rounded-xl border border-graphite-800 text-left space-y-2 font-sans text-[13px] text-vapor-300">
                <div className="flex justify-between">
                  <span className="text-vapor-400">Data & Horário:</span>
                  <span className="text-amber-400 font-bold font-mono">{formatarDataHora(data.agendamento.inicio)}</span>
                </div>
                {data.agendamento.previsao_entrega && (
                  <div className="flex justify-between">
                    <span className="text-vapor-400">Previsão de Término/Entrega:</span>
                    <span className="text-emerald-400 font-bold font-mono">{formatarDataHora(data.agendamento.previsao_entrega)}</span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span className="text-vapor-400">Tempo de Execução:</span>
                  <span className="text-vapor-200 font-bold font-mono">{formatarDuracao(data.agendamento.duracao_total || 0)}</span>
                </div>
                {data.agendamento.preco_estimado_total ? (
                  <div className="flex justify-between border-t border-graphite-800/80 pt-2 font-bold text-vapor-100">
                    <span>Valor Total da Proposta:</span>
                    <span className="text-amber-400">{formatarMoeda(data.agendamento.preco_estimado_total)}</span>
                  </div>
                ) : null}
              </div>

              {/* BLOCO DE COBRANÇA DE SINAL PIX */}
              {data.agendamento.sinal?.ativo && (data.agendamento.sinal.valor || 0) > 0 ? (
                <div className="w-full bg-amber-500/10 border border-amber-500/30 p-4 rounded-xl text-left space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-amber-400 text-[14px]">Sinal Solicitado para Confirmar a Vaga:</span>
                    <span className="font-mono text-[18px] font-extrabold text-amber-400">
                      {formatarMoeda(data.agendamento.sinal.valor)}
                    </span>
                  </div>

                  {data.agendamento.sinal.pix_payload ? (
                    <div className="bg-graphite-950 p-4 rounded-xl border border-graphite-800 text-center space-y-3">
                      <p className="text-[13px] text-vapor-200 font-medium">Escaneie o QR Code abaixo ou copie a chave Pix Copia e Cola:</p>
                      
                      <img 
                        src={gerarQrCodeUrl(data.agendamento.sinal.pix_payload)} 
                        alt="QR Code Pix Sinal" 
                        className="w-44 h-44 mx-auto rounded-lg bg-white p-2 border border-graphite-700 shadow-md" 
                      />

                      <Button
                        tone="amber"
                        size="md"
                        onClick={() => handleCopiarPix(data.agendamento?.sinal?.pix_payload || undefined)}
                        className="w-full flex items-center justify-center gap-2 font-bold min-h-[44px]"
                      >
                        {copiadoPix ? <Check size={16} /> : <Copy size={16} />}
                        <span>{copiadoPix ? 'Código Pix Copiado!' : 'Copiar Código Pix (Copia e Cola)'}</span>
                      </Button>
                    </div>
                  ) : (
                    <div className="p-3 bg-graphite-950 rounded-xl border border-amber-500/20 text-center text-[13px] text-amber-300">
                      Solicite a chave Pix da oficina ou envie o comprovante diretamente pelo WhatsApp abaixo para garantir sua vaga.
                    </div>
                  )}

                  <p className="text-[12px] text-vapor-400 leading-relaxed">
                    <strong>Importante:</strong> Após efetuar o pagamento, envie o comprovante no botão abaixo para que nossa equipe valide a sua reserva.
                  </p>
                </div>
              ) : null}

              {/* BOTÃO WHATSAPP DE CONTATO / ENVIO DE COMPROVANTE */}
              {data.oficina.telefone && (
                <a
                  href={`https://wa.me/${formatarTelefoneWhatsapp(data.oficina.telefone) || data.oficina.telefone.replace(/\D/g, '')}?text=${encodeURIComponent(
                    `Olá! Efetuei o agendamento da proposta (OS #${data.agendamento.numero_os}) para ${formatarDataHora(data.agendamento.inicio)}.`
                  )}`}
                  target="_blank"
                  rel="noreferrer"
                  className="w-full py-3.5 bg-emerald-500 hover:bg-emerald-400 text-graphite-950 font-bold rounded-xl flex items-center justify-center gap-2 transition shadow-lg text-[15px] min-h-[48px]"
                >
                  <Phone size={18} /> Enviar Comprovante no WhatsApp
                </a>
              )}
            </Card>
          )
        )}

        {/* MENSAGEM DE EXPIRAÇÃO */}
        {isExpirado && (
          <Card className="p-5 bg-rose-500/10 border-rose-500/30 flex items-center gap-3 text-rose-300 font-sans text-[14px]">
            <AlertTriangle size={24} className="shrink-0 text-rose-400" />
            <span>
              Esta proposta atingiu a data limite de validade. Entre em contato com a oficina para solicitar a atualização das opções.
            </span>
          </Card>
        )}

        {/* BANNER DE INFORMAÇÃO QUANDO O CLIENTE JÁ ESCOLHEU UM PACOTE MAS AINDA NÃO AGENDOU */}
        {isAprovado && !isAgendado && (
          <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl p-4 flex items-center justify-between gap-3 text-amber-300 font-sans text-[13.5px]">
            <div className="flex items-center gap-2.5">
              <Sparkles size={18} className="text-amber-400 shrink-0" />
              <span>
                {data.modo_orcamento === 'simples'
                  ? 'Você aprovou esta proposta! Escolha a data e o melhor horário abaixo para realizar o seu atendimento.'
                  : `Você escolheu o pacote ${nivelAprovadoObj?.titulo || ''}. Escolha a data e horário abaixo para agendar, ou selecione outro pacote nos cards se desejar alterar sua escolha.`}
              </span>
            </div>
          </div>
        )}

        {/* CARDS DE PROPOSTA COM SUPORTE A ORÇAMENTO SIMPLES (1 CARD) OU 3 NÍVEIS (3 CARDS) */}
        {(() => {
          const isSimples = data.modo_orcamento === 'simples' || (data.niveis && data.niveis.length === 1);
          const niveisExibir = isSimples
            ? (data.niveis || []).filter((n) => n.nivel === 'essencial').length > 0
              ? (data.niveis || []).filter((n) => n.nivel === 'essencial')
              : (data.niveis || []).slice(0, 1)
            : (data.niveis || []);

          return (
            <div className={`pt-4 ${isSimples ? 'max-w-xl mx-auto w-full' : 'grid grid-cols-1 md:grid-cols-3 gap-6'}`}>
              {niveisExibir.map((n) => {
                const isDestaque = !isSimples && n.destaque;
                const isEstaAprovada = isAprovado && (isSimples || data.nivel_aprovado === n.nivel || escolhaSucesso === n.nivel);

                let orderClass = 'order-3 md:order-3';
                if (!isSimples) {
                  if (n.nivel === 'recomendado') orderClass = 'order-1 md:order-2';
                  if (n.nivel === 'essencial') orderClass = 'order-2 md:order-1';
                } else {
                  orderClass = 'w-full';
                }

                const tituloCard = isSimples && (!n.titulo || n.titulo.toLowerCase() === 'essencial')
                  ? 'Proposta de Serviços'
                  : n.titulo;

                return (
                  <Card
                    key={n.nivel}
                    className={`p-6 pt-7 flex flex-col justify-between gap-6 relative transition-all overflow-visible ${orderClass} ${isEstaAprovada
                        ? 'bg-emerald-950/30 border-2 border-emerald-500 shadow-2xl'
                        : isDestaque
                          ? 'bg-graphite-900 border-2 border-amber-500 shadow-2xl shadow-amber-500/10 md:-translate-y-2'
                          : 'bg-graphite-900 border-graphite-800'
                      }`}
                  >
                    {/* BADGES DE DESTAQUE COM OVERFLOW-VISIBLE */}
                    {isDestaque && !isEstaAprovada && (
                      <div className="absolute -top-3.5 left-1/2 -translate-x-1/2 bg-amber-500 text-graphite-950 font-mono text-[11px] font-bold uppercase tracking-widest px-3.5 py-1 rounded-full flex items-center gap-1.5 shadow-lg z-10 whitespace-nowrap">
                        <Star size={13} fill="currentColor" />
                        <span>Mais Escolhido</span>
                      </div>
                    )}

                    {isEstaAprovada && (
                      <div className="absolute -top-3.5 left-1/2 -translate-x-1/2 bg-emerald-500 text-graphite-950 font-mono text-[11px] font-bold uppercase tracking-widest px-3.5 py-1 rounded-full flex items-center gap-1.5 shadow-lg z-10 whitespace-nowrap">
                        <Check size={13} strokeWidth={3} />
                        <span>{isSimples ? 'Proposta Aprovada' : (isAgendado ? 'Sua Escolha' : 'Sua Escolha Atual')}</span>
                      </div>
                    )}

                    {/* HEADER DO CARD */}
                    <div className="flex flex-col gap-4">
                      <div className="flex flex-col gap-1 min-h-[50px]">
                        <h3 className="font-display text-[20px] uppercase tracking-wide text-vapor-100">
                          {tituloCard}
                        </h3>
                        {n.descricao ? (
                          <p className="font-sans text-[13px] text-vapor-400 line-clamp-2 leading-tight">
                            {n.descricao}
                          </p>
                        ) : (
                          <span className="font-sans text-[13px] text-vapor-500 italic">
                            {isSimples ? 'Serviços selecionados para o seu veículo' : 'Sem descrição adicional'}
                          </span>
                        )}
                      </div>

                      {/* PREÇO E TEMPO */}
                      <div className="flex flex-col bg-graphite-950/60 p-3.5 rounded-xl border border-graphite-800">
                        <span className="font-mono text-[11px] text-vapor-400 uppercase tracking-wider">
                          Investimento Total
                        </span>
                        <div className="flex items-baseline gap-2 flex-wrap">
                          {n.valor_original && n.valor_original > n.valor_total && (
                            <span className="font-mono text-[16px] text-vapor-500 line-through">
                              {formatarMoeda(n.valor_original)}
                            </span>
                          )}
                          <span className="font-mono text-[26px] font-bold text-amber-400">
                            {formatarMoeda(n.valor_total)}
                          </span>
                        </div>
                        <span className="font-mono text-[12px] text-vapor-400 flex items-center gap-1 mt-0.5">
                          <Clock size={13} /> Tempo estimado: {formatarDuracao(n.duracao_total || (n.itens || []).reduce((acc: number, it: any) => acc + (it.duracao_minutos || 0), 0) || 0)}
                        </span>
                      </div>

                      {/* LISTA DE SERVIÇOS INCLUÍDOS */}
                      <div className="flex flex-col gap-2">
                        <span className="font-mono text-[11px] text-vapor-400 uppercase tracking-wider">
                          O que está incluído:
                        </span>
                        <ul className="flex flex-col gap-2.5">
                          {n.itens.map((it, idx) => (
                            <li key={idx} className="flex items-start gap-2.5 font-sans text-[13.5px]">
                              <div className="p-0.5 bg-emerald-500/20 text-emerald-400 rounded mt-0.5 shrink-0">
                                <Check size={13} strokeWidth={2.5} />
                              </div>
                              <div className="flex flex-col flex-1 min-w-0">
                                <div className="flex items-baseline justify-between gap-2">
                                  <span
                                    title={it.servico_nome}
                                    className="font-bold text-vapor-100 line-clamp-2 leading-snug break-words"
                                  >
                                    {it.servico_nome}
                                  </span>
                                  <div className="flex items-center gap-1.5 shrink-0">
                                    {it.preco !== undefined && it.preco !== null && Number(it.preco) === 0 && (
                                      <span className="inline-flex items-center gap-1 font-sans font-bold text-[10.5px] text-emerald-400 bg-emerald-500/15 border border-emerald-500/30 px-1.5 py-0.5 rounded">
                                        🎁 Cortesia
                                      </span>
                                    )}
                                    {it.duracao_minutos > 0 && (
                                      <span className="inline-flex items-center gap-1 font-mono text-[11px] text-vapor-400 bg-graphite-950/80 px-2 py-0.5 rounded border border-graphite-800 shrink-0">
                                        <Clock size={10} className="text-amber-400" />
                                        {formatarDuracao(it.duracao_minutos)}
                                      </span>
                                    )}
                                  </div>
                                </div>
                                {it.servico_descricao && (
                                  <span className="text-[12px] text-vapor-400 line-clamp-2 leading-tight mt-0.5">
                                    {it.servico_descricao}
                                  </span>
                                )}
                              </div>
                            </li>
                          ))}
                        </ul>
                      </div>
                    </div>

                    {/* BOTÃO DE ESCOLHA / TROCA */}
                    {podeTrocarOuResponder && (
                      <Button
                        tone={isEstaAprovada ? 'emerald' : isDestaque ? 'amber' : 'graphite'}
                        size="lg"
                        onClick={() => handleResponder(n.nivel, true)}
                        loading={responding}
                        disabled={isEstaAprovada}
                        className="w-full flex items-center justify-center gap-2 mt-4 font-bold min-h-[48px]"
                      >
                        {isEstaAprovada ? (
                          <>
                            <Check size={16} />
                            <span>{isSimples ? 'Proposta Aprovada' : 'Pacote Selecionado'}</span>
                          </>
                        ) : isAprovado ? (
                          <>
                            <RefreshCw size={15} />
                            <span>Trocar para esta opção</span>
                          </>
                        ) : (
                          <span>{isSimples ? 'Aprovar Orçamento' : 'Escolher esta opção'}</span>
                        )}
                      </Button>
                    )}
                  </Card>
                );
              })}
            </div>
          );
        })()}

        {/* FOTOS DE AVALIAÇÃO DO VEÍCULO (SOMENTE SE CHECKBOX INCLUIR_FOTOS MARCADO) */}
        {Boolean(data.incluir_fotos) && fotosPublicas.length > 0 && (
          <Card className="p-5 bg-graphite-900 border border-graphite-800 rounded-2xl flex flex-col gap-4 mt-4 shadow-xl">
            <div className="flex items-center justify-between border-b border-graphite-800 pb-2.5">
              <div className="flex items-center gap-2 text-amber-400 font-sans font-bold text-[14px] uppercase tracking-wide">
                <Camera size={18} />
                <span>Fotos de Avaliação do Veículo ({fotosPublicas.length})</span>
              </div>
              <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded bg-amber-500/10 text-amber-400 border border-amber-500/20">
                Registro Visual
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
              {fotosPublicas.map((foto) => {
                const ehDepois = foto.tipo === 'depois' || Boolean(foto.descricao?.includes('[DEPOIS]'));
                const descLimpa = foto.descricao
                  ? foto.descricao.replace(/\[ANTES\]/g, '').replace(/\[DEPOIS\]/g, '').trim()
                  : '';
                return (
                  <div
                    key={foto.id}
                    className="flex flex-col rounded-xl overflow-hidden bg-graphite-950 border border-graphite-800"
                  >
                    <div className="relative aspect-[4/3] bg-black/40 overflow-hidden">
                      <img
                        src={foto.url}
                        alt={descLimpa || (ehDepois ? 'Foto depois dos serviços' : 'Foto antes dos serviços')}
                        className="w-full h-full object-cover"
                      />
                      <span
                        className={`absolute top-2 left-2 text-[10px] font-mono font-bold uppercase px-2 py-0.5 rounded border ${
                          ehDepois
                            ? 'bg-emerald-950/90 text-emerald-300 border-emerald-500/40'
                            : 'bg-slate-950/90 text-cyan-300 border-cyan-500/40'
                        }`}
                      >
                        {ehDepois ? 'Depois' : 'Antes'}
                      </span>
                    </div>
                    {(descLimpa || foto.created_at) && (
                      <div className="p-2.5 flex flex-col gap-0.5">
                        {descLimpa && (
                          <span className="font-sans text-[12px] text-vapor-200 line-clamp-2">
                            {descLimpa}
                          </span>
                        )}
                        {foto.created_at && (
                          <span className="font-mono text-[10px] text-vapor-500">
                            {formatarDataHora(foto.created_at)}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </Card>
        )}

        {/* CARD DE OBSERVAÇÕES E TERMOS DO ORÇAMENTO */}
        {(() => {
          const hasResp = Boolean(data.incluir_termo_responsabilidade ?? data.incluir_termos ?? false);
          const hasGar = Boolean(data.incluir_termo_garantia ?? data.incluir_termos ?? false);
          const hasRiscoSeparado = false;

          if (!data.observacoes && !hasResp && !hasGar && !hasRiscoSeparado) return null;

          const mesesGar = data.garantia_meses || 3;
          const prazoGarantiaFormatado = `${mesesGar} ${mesesGar === 1 ? 'mês' : 'meses'}`;

          return (
            <Card className="p-5 bg-graphite-900 border border-graphite-800 rounded-2xl flex flex-col gap-4 mt-4 shadow-xl">
              <div className="flex items-center justify-between border-b border-graphite-800 pb-2.5">
                <div className="flex items-center gap-2 text-amber-400 font-sans font-bold text-[14px] uppercase tracking-wide">
                  <ShieldCheck size={18} />
                  <span>Termos, Condições & Garantia da Proposta</span>
                </div>
                <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded bg-amber-500/10 text-amber-400 border border-amber-500/20">
                  Acompanha a OS e Vistoria
                </span>
              </div>

              {/* Observações específicas da proposta */}
              {data.observacoes && (
                <div className="flex flex-col gap-1">
                  <span className="font-bold text-xs text-vapor-300">Observações da Oficina:</span>
                  <div className="font-sans text-[13px] text-vapor-200 whitespace-pre-wrap leading-relaxed bg-graphite-950 p-3.5 rounded-xl border border-graphite-800">
                    {data.observacoes}
                  </div>
                </div>
              )}

              {/* Termo de Responsabilidade & Riscos Técnicos (CDC) */}
              {hasResp && (
                <div className="flex flex-col gap-1.5">
                  <span className="font-bold text-xs text-vapor-300 flex items-center gap-1.5">
                    <FileText size={13} className="text-cyan-400" />
                    <span>Termo de Responsabilidade & Riscos Técnicos (CDC):</span>
                  </span>
                  <p className="font-sans text-xs text-vapor-400 leading-relaxed whitespace-pre-line bg-graphite-950/80 p-3 rounded-xl border border-graphite-800">
                    {textoResponsabilidadeExibir}
                  </p>
                  {data.termo_risco_observacoes && (
                    <div className="bg-amber-500/10 border border-amber-500/30 rounded-lg p-2.5 flex flex-col gap-0.5 text-xs">
                      <span className="text-[11px] font-bold text-amber-400">Condições & Riscos Observados:</span>
                      <p className="text-vapor-300 whitespace-pre-line text-[11px]">{data.termo_risco_observacoes}</p>
                    </div>
                  )}
                </div>
              )}

              {/* Termo de Garantia (Específico ou Padrão Jurídico) */}
              {hasGar && (
                <div className="flex flex-col gap-1.5 pt-2 border-t border-graphite-800">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-xs text-amber-400 uppercase tracking-wide flex items-center gap-1.5">
                      <ShieldCheck size={14} />
                      <span>Termo de Garantia ({data.termo_garantia?.titulo || `Prazo: ${prazoGarantiaFormatado}`})</span>
                    </span>
                    <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded bg-amber-500/10 text-amber-400 border border-amber-500/20 font-bold">
                      {prazoGarantiaFormatado}
                    </span>
                  </div>
                  <div className="font-sans text-xs text-vapor-300 leading-relaxed whitespace-pre-line bg-amber-500/5 p-3 rounded-xl border border-amber-500/20 flex flex-col gap-2">
                    {data.termo_garantia ? (
                      <p>{data.termo_garantia.conteudo}</p>
                    ) : (
                      <>
                        <p>
                          A <strong>{data.oficina?.nome || 'empresa'}</strong> garante os serviços executados pelo prazo de <strong>{prazoGarantiaFormatado}</strong> informado na OS, exclusivamente contra falhas decorrentes da execução do serviço.
                        </p>
                        <p className="text-[11px] text-vapor-400">
                          <strong>EXCLUSÕES DE GARANTIA:</strong> acidentes, impactos, desgaste natural, falta de manutenção, uso inadequado, produtos químicos ou corrosivos, seivas, dejetos de aves, agentes ambientais, lavagem incorreta, intervenção de terceiros, defeitos preexistentes ou problemas sem relação com o serviço realizado.
                        </p>
                        <p className="text-[11px] text-vapor-400 italic">
                          O cliente declara estar ciente das condições e orientações de conservação.
                        </p>
                      </>
                    )}
                  </div>
                </div>
              )}

              {/* Termo de Ciência e Autorização com Risco Específico (Caso responsabilidade não esteja ativa) */}
              {hasRiscoSeparado && (
                <div className="flex flex-col gap-2 pt-3 border-t border-amber-500/20 bg-amber-500/[0.03] -mx-5 -mb-5 p-5 rounded-b-2xl border-t">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-xs text-amber-400 uppercase tracking-wide flex items-center gap-1.5">
                      <AlertTriangle size={15} className="text-amber-400" />
                      <span>Termo de Ciência e Autorização de Serviço com Risco Específico</span>
                    </span>
                    <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 font-bold">
                      Anexo Contratual CDC
                    </span>
                  </div>

                  <div className="bg-graphite-950 p-2.5 rounded-lg border border-graphite-800 text-xs">
                    <span className="text-vapor-400 font-semibold">Serviço: </span>
                    <span className="text-amber-400 font-bold">{data.termo_risco_servico || 'Procedimentos Especializados com Risco Técnico'}</span>
                  </div>

                  <div className="text-[11px] text-vapor-300 leading-relaxed flex flex-col gap-1.5">
                    <p>
                      Declaro estar ciente de que o serviço acima possui riscos inerentes à sua execução, especialmente em razão do estado de conservação, manutenção e condições preexistentes do veículo.
                    </p>
                    <p>
                      Autorizo expressamente a <strong>{data.oficina?.nome || 'empresa'}</strong> a realizar o serviço, reconhecendo que a empresa não poderá ser responsabilizada por falhas ou danos decorrentes exclusivamente de defeitos preexistentes ou ocultos, falta de manutenção, desgaste natural, reparos anteriores, adaptações, peças, vedações, chicotes, conectores, módulos ou componentes já danificados, vencidos ou deteriorados e não identificáveis em inspeção visual comum.
                    </p>
                    <p>
                      A empresa compromete-se a executar o serviço com técnica, cautela e procedimentos adequados, permanecendo responsável pelos danos que forem comprovadamente decorrentes de defeito na própria prestação do serviço.
                    </p>
                    <p className="text-[10px] text-vapor-400">
                      Declaro ter recebido previamente informações sobre os riscos e autorizo a execução nos termos dos arts. 6º, III; 8º; 14, §3º; 40; 46 e 54, §4º, do Código de Defesa do Consumidor – Lei nº 8.078/90.
                    </p>
                  </div>

                  {data.termo_risco_observacoes && (
                    <div className="bg-amber-500/10 border border-amber-500/30 rounded-lg p-3 flex flex-col gap-1">
                      <span className="text-[11px] font-bold text-amber-400 uppercase tracking-wide">
                        Riscos específicos informados:
                      </span>
                      <p className="text-xs text-vapor-200 whitespace-pre-wrap font-sans">
                        {data.termo_risco_observacoes}
                      </p>
                    </div>
                  )}

                  <div className="text-[11px] font-bold text-vapor-200 bg-graphite-950 p-2.5 rounded-lg border border-graphite-800 text-center">
                    ✓ Li, compreendi os riscos informados e autorizo a execução do serviço ao aprovar esta proposta.
                  </div>
                </div>
              )}
            </Card>
          );
        })()}

        {/* OPÇÃO DE RECUSAR SE AINDA PUDER RESPONDER */}
        {podeTrocarOuResponder && !isAprovado && (
          <div className="flex justify-center mt-2">
            <button
              onClick={() => handleResponder('essencial', false)}
              disabled={responding}
              className="font-sans text-[13px] text-vapor-400 hover:text-rose-400 transition-colors underline underline-offset-4 p-2 min-h-[44px]"
            >
              Não tenho interesse no momento
            </button>
          </div>
        )}

        {/* PARTE 2: AGENDAMENTO ONLINE DE HORÁRIO PELO CLIENTE (EXIBIDO APÓS APROVAÇÃO E SE AINDA NÃO AGENDOU) */}
        {isAprovado && !isAgendado && data.oficina?.orcamento_agendamento_cliente !== false && (() => {
          const nivelAprovado = data.niveis?.find((n) => n.nivel === (data.nivel_aprovado || escolhaSucesso)) || data.niveis?.[0];
          const itensLocais: ItemAgendamentoPublico[] =
            nivelAprovado?.itens?.map((i) => ({
              servico_id: i.servico_id,
              combo_id: i.combo_id || null,
              duracao_minutos: i.duracao_minutos || null,
            })) || [];
          const itensParaConsulta: ItemAgendamentoPublico[] = (data.itens_aprovados && data.itens_aprovados.length > 0)
            ? data.itens_aprovados
            : itensLocais;

          return (
            <Card className="p-6 bg-graphite-900 border-2 border-amber-500/60 rounded-2xl flex flex-col gap-6 shadow-2xl mt-4">
              <div className="flex flex-col gap-1 border-b border-graphite-800 pb-4">
                <h3 className="font-display text-[20px] text-vapor-100 uppercase tracking-wide flex items-center gap-2">
                  <Sparkles className="text-amber-500" size={22} />
                  <span>Escolha a Data e Horário para o Atendimento</span>
                </h3>
                <p className="font-sans text-[14px] text-vapor-300">
                  Selecione o dia e horário de sua preferência para agendar o serviço{' '}
                  <strong className="text-amber-400">{nivelAprovadoObj?.titulo || 'escolhido'}</strong>.
                </p>
              </div>

              <SeletorHorarioPublico
                tenantId={data.oficina?.tenant_id || ''}
                categoriaId={data.categoria_id || null}
                itens={itensParaConsulta}
                dataSelecionada={dataSelecionada}
                setDataSelecionada={setDataSelecionada}
                horarioSelecionado={horarioSelecionado}
                setHorarioSelecionado={setHorarioSelecionado}
                onSlotSelecionadoObj={setSlotSelecionadoObj}
                politicaCancelamento={data.oficina?.pdf_texto_observacoes_orcamento}
                aceiteCheck={transbordoAceito}
                onAceiteChange={setTransbordoAceito}
                theme="amber"
              />

              {/* OPÇÃO B: COLETA DE DADOS MÍNIMOS SE O ORÇAMENTO NÃO TIVER CLIENTE CADASTRADO */}
              {data.tem_cliente_cadastrado === false && (
                <div className="p-4 bg-graphite-950/80 rounded-xl border border-amber-500/30 flex flex-col gap-3">
                  <div className="flex flex-col gap-0.5">
                    <span className="font-mono text-[12px] text-amber-400 uppercase tracking-wider font-bold flex items-center gap-1.5">
                      <User size={14} />
                      <span>3. Seus dados para o agendamento</span>
                    </span>
                    <p className="font-sans text-[12px] text-vapor-400">
                      Preencha seus dados de contato para registrarmos sua Ordem de Serviço na agenda da oficina.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="flex flex-col gap-1">
                      <label className="font-sans text-[12px] font-bold text-vapor-200">
                        Nome Completo <span className="text-amber-400">*</span>
                      </label>
                      <input
                        type="text"
                        value={clienteNomePublico}
                        onChange={(e) => {
                          setClienteNomePublico(e.target.value);
                          if (erroAgendamento) setErroAgendamento(null);
                        }}
                        placeholder="Ex: João da Silva"
                        className="w-full bg-graphite-900 border border-graphite-700 rounded-xl px-3.5 py-2.5 text-[14px] text-vapor-100 placeholder:text-vapor-500 focus:outline-none focus:border-amber-500 min-h-[44px]"
                      />
                    </div>

                    <div className="flex flex-col gap-1">
                      <label className="font-sans text-[12px] font-bold text-vapor-200">
                        WhatsApp / Telefone{' '}
                        {semCelularPublico ? (
                          <span className="text-vapor-400 font-normal">(Opcional)</span>
                        ) : (
                          <span className="text-amber-400">*</span>
                        )}
                      </label>
                      <input
                        type="tel"
                        value={clienteTelefonePublico}
                        disabled={semCelularPublico}
                        onChange={(e) => {
                          setClienteTelefonePublico(e.target.value);
                          if (erroAgendamento) setErroAgendamento(null);
                        }}
                        placeholder={semCelularPublico ? 'Sem celular / WhatsApp' : '(11) 99999-9999'}
                        className="w-full bg-graphite-900 border border-graphite-700 rounded-xl px-3.5 py-2.5 text-[14px] text-vapor-100 placeholder:text-vapor-500 focus:outline-none focus:border-amber-500 min-h-[44px] disabled:opacity-50 disabled:cursor-not-allowed"
                      />
                      <label className="flex items-center gap-2 cursor-pointer select-none mt-1">
                        <input
                          type="checkbox"
                          checked={semCelularPublico}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            setSemCelularPublico(checked);
                            if (checked) setClienteTelefonePublico('');
                            if (erroAgendamento) setErroAgendamento(null);
                          }}
                          className="w-4 h-4 accent-amber-500 rounded bg-graphite-900 border-graphite-600"
                        />
                        <span className="font-sans text-[11.5px] text-vapor-300">
                          Não possuo celular / WhatsApp
                        </span>
                      </label>
                    </div>

                    {!data.veiculo && (
                      <>
                        <div className="flex flex-col gap-1">
                          <label className="font-sans text-[12px] font-medium text-vapor-300 flex items-center gap-1">
                            <Car size={13} className="text-vapor-400" />
                            <span>Veículo / Modelo (Opcional)</span>
                          </label>
                          <input
                            type="text"
                            value={veiculoModeloPublico}
                            onChange={(e) => setVeiculoModeloPublico(e.target.value)}
                            placeholder="Ex: Honda Civic Preto"
                            className="w-full bg-graphite-900 border border-graphite-700 rounded-xl px-3.5 py-2.5 text-[14px] text-vapor-100 placeholder:text-vapor-500 focus:outline-none focus:border-amber-500 min-h-[44px]"
                          />
                        </div>

                        <div className="flex flex-col gap-1">
                          <label className="font-sans text-[12px] font-medium text-vapor-300">
                            Placa (Opcional)
                          </label>
                          <input
                            type="text"
                            value={veiculoPlacaPublico}
                            onChange={(e) => setVeiculoPlacaPublico(e.target.value.toUpperCase())}
                            placeholder="Ex: ABC1D23 (ou deixe vazio)"
                            maxLength={8}
                            className="w-full bg-graphite-900 border border-graphite-700 rounded-xl px-3.5 py-2.5 text-[14px] font-mono uppercase text-vapor-100 placeholder:text-vapor-500 focus:outline-none focus:border-amber-500 min-h-[44px]"
                          />
                        </div>
                      </>
                    )}
                  </div>
                </div>
              )}

              {/* CONFIRMAÇÃO DO AGENDAMENTO */}
              {dataSelecionada && horarioSelecionado && (
                <div className="p-4 bg-graphite-950 rounded-xl border border-graphite-800 flex flex-col gap-3 mt-2">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-graphite-800 pb-3">
                    <div className="flex flex-col">
                      <span className="font-sans text-[12px] text-vapor-400">Resumo da Escolha:</span>
                      <span className="font-display text-[16px] text-vapor-100 uppercase">
                        {nivelAprovadoObj?.titulo} • {formatarMoeda(nivelAprovadoObj?.valor_total || 0)}
                      </span>
                    </div>

                    <div className="flex flex-col sm:items-end">
                      <span className="font-sans text-[12px] text-vapor-400">Data & Horário Selecionado:</span>
                      <span className="font-mono text-[15px] font-bold text-amber-400">
                        {formatarData(dataSelecionada)} às {horarioSelecionado.substring(0, 5)}
                      </span>
                    </div>
                  </div>

                  {erroAgendamento && (
                    <div className="p-3 bg-rose-500/10 border border-rose-500/30 rounded-lg text-rose-300 font-sans text-[13px] flex items-center gap-2">
                      <AlertTriangle size={16} className="shrink-0 text-rose-400" />
                      <span>{erroAgendamento}</span>
                    </div>
                  )}

                  <Button
                    tone="amber"
                    size="lg"
                    onClick={handleConfirmarAgendamento}
                    loading={agendando}
                    disabled={agendando || (isTransbordoSlot && !transbordoAceito)}
                    className="w-full flex items-center justify-center gap-2 font-bold min-h-[52px] text-[15px]"
                  >
                    <CheckCircle2 size={18} />
                    <span>Confirmar Agendamento</span>
                  </Button>
                </div>
              )}
            </Card>
          );
        })()}

        {/* Provas Sociais Verificadas dos Serviços deste Orçamento */}
        {avaliacoesOficina && avaliacoesOficina.total > 0 && (
          <div className="max-w-3xl mx-auto w-full pt-4">
            <BlocoAvaliacoesPublicas
              resumo={avaliacoesOficina}
              titulo="Avaliações Reais de Quem Já Fez"
              subtitulo="Opiniões verificadas de clientes atendidos por esta estética."
              maxItens={4}
              compacto
            />
          </div>
        )}

        {/* Rodapé Legal Público */}
        <footer className="py-8 text-center text-xs text-vapor-500 border-t border-graphite-800/80 mt-8 max-w-3xl mx-auto w-full">
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3">
            <span>{data.oficina?.nome || 'Oficina'} • NuvemWash</span>
            <div className="flex items-center gap-4">
              <Link to="/termos-de-uso" target="_blank" className="text-vapor-400 hover:text-amber-400 transition-colors">
                Termos de Uso
              </Link>
              <span>•</span>
              <Link to="/politica-de-privacidade" target="_blank" className="text-vapor-400 hover:text-amber-400 transition-colors">
                Política de Privacidade
              </Link>
            </div>
          </div>
        </footer>
      </div>

      {/* MODAL DE ASSINATURA DIGITAL DE ACEITE DO ORÇAMENTO */}
      <Modal
        isOpen={showModalAceiteAssinatura}
        onClose={() => {
          if (!responding) {
            setShowModalAceiteAssinatura(false);
            setNivelPendenteAceite(null);
          }
        }}
        title="Aceite e Assinatura Digital"
        subtitle="Por favor, confirme seu nome e assine no quadro abaixo para aprovar esta proposta."
        maxWidth="lg"
      >
        <div className="flex flex-col gap-4">
          {erroModalAssinatura && (
            <div className="p-3 bg-rose-500/10 border border-rose-500/30 rounded-lg text-rose-300 font-sans text-[13px] flex items-center gap-2">
              <AlertTriangle size={16} className="shrink-0 text-rose-400" />
              <span>{erroModalAssinatura}</span>
            </div>
          )}

          <div className="flex flex-col gap-1.5">
            <label className="font-sans text-[13px] font-medium text-vapor-300">
              Nome Completo do Assinante{' '}
              {data.tem_cliente_cadastrado === false && <span className="text-amber-400">*</span>}
            </label>
            <input
              type="text"
              value={nomeAssinante}
              onChange={(e) => {
                setNomeAssinante(e.target.value);
                if (erroModalAssinatura) setErroModalAssinatura(null);
              }}
              placeholder="Digite seu nome completo"
              className="bg-graphite-900 border border-graphite-700 rounded-lg px-3.5 py-2.5 text-[14px] text-vapor-100 placeholder:text-vapor-500 focus:outline-none focus:border-amber-500"
            />
          </div>

          {/* TERMOS DE RESPONSABILIDADE E GARANTIA PARA CIÊNCIA ANTES DA ASSINATURA (SOMENTE SE ATIVOS) */}
          {(() => {
            const modalHasResp = Boolean(data.incluir_termo_responsabilidade ?? data.incluir_termos ?? false);
            const modalHasGar = Boolean(data.incluir_termo_garantia ?? data.incluir_termos ?? false);
            if (!modalHasResp && !modalHasGar) return null;

            return (
              <div className="p-3 bg-graphite-950 border border-graphite-800 rounded-lg flex flex-col gap-2 max-h-36 overflow-y-auto text-xs text-vapor-300 leading-relaxed shadow-inner">
                <div className="flex items-center gap-1.5 text-amber-400 font-bold uppercase tracking-wider text-[11px]">
                  <ShieldCheck size={14} />
                  <span>Ciência dos Termos e Condições:</span>
                </div>
                {modalHasResp && (
                  <p className="whitespace-pre-line text-vapor-400 text-[11.5px]">
                    {textoResponsabilidadeExibir}
                  </p>
                )}

                {modalHasGar && (
                  <div className={`${modalHasResp ? 'pt-2 mt-1 border-t border-graphite-800' : ''} flex flex-col gap-1`}>
                    <span className="font-bold text-amber-400 text-[11px] uppercase tracking-wide">
                      Garantia: {data.termo_garantia?.titulo || `${data.garantia_meses || 3} ${data.garantia_meses === 1 ? 'mês' : 'meses'}`}
                    </span>
                    <p className="whitespace-pre-line text-vapor-300 text-[11.5px]">
                      {data.termo_garantia?.conteudo || `Garantia de ${data.garantia_meses || 3} ${data.garantia_meses === 1 ? 'mês' : 'meses'} conforme condições descritas nesta proposta.`}
                    </p>
                  </div>
                )}
              </div>
            );
          })()}

          <div className="flex flex-col gap-1.5">
            <label className="font-sans text-[13px] font-medium text-vapor-300">
              Sua Assinatura Digital
            </label>
            <CanvasAssinatura
              onSaveSignature={handleConfirmarAceiteComAssinatura}
              saveButtonText="Aprovar Proposta com Assinatura"
              disabled={responding}
            />
          </div>
        </div>
      </Modal>
    </div>
  );
};
