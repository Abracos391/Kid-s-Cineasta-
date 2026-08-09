import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import Button from '../components/ui/Button';
import Card from '../components/ui/Card';
import { jsPDF } from 'jspdf';

// Imagens provisórias da internet para não deixar o app quebrado
const FALLBACK_IMAGES: Record<string, string> = {
    '/print_cadastro.png': 'https://images.unsplash.com/photo-1614036634955-897d51970663?auto=format&fit=crop&w=800&q=80', // Ex: Tela de Login
    '/print_avatar.png': 'https://images.unsplash.com/photo-1544716278-ca5e3f4abd8c?auto=format&fit=crop&w=800&q=80',   // Ex: Livro/Criação
    '/print_historia.png': 'https://images.unsplash.com/photo-1519681393784-d120267933ba?auto=format&fit=crop&w=800&q=80', // Ex: Montanhas/História
    '/print_leitura.png': 'https://images.unsplash.com/photo-1533227268428-f9ed0900fb3b?auto=format&fit=crop&w=800&q=80',  // Ex: Leitura
    '/print_escola.png': 'https://images.unsplash.com/photo-1503676260728-1c00da094a0b?auto=format&fit=crop&w=800&q=80'    // Ex: Escola
};

const Tutorial: React.FC = () => {
  const navigate = useNavigate();

  const handleDownloadPDF = () => {
    const doc = new jsPDF();
    
    // Configurações Gerais de Layout
    const primaryColor = [28, 117, 188]; // Azul Cartoon (#1C75BC)
    const accentColor = [255, 107, 107];  // Rosa Cartoon
    const darkColor = [33, 33, 33];
    const lightColor = [245, 247, 250];

    // --- CAPA DO MANUAL ---
    doc.setFillColor(primaryColor[0], primaryColor[1], primaryColor[2]);
    doc.rect(0, 0, 210, 297, 'F');
    
    // Detalhe de design na capa (círculo decorativo)
    doc.setFillColor(255, 255, 255, 0.15);
    doc.circle(105, 150, 80, 'F');

    // Título da Capa
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(36);
    doc.text('CINEASTA KIDS', 105, 90, { align: 'center' });
    
    doc.setFontSize(18);
    doc.setFont('helvetica', 'normal');
    doc.text('MANUAL COMPLETO DO USUÁRIO', 105, 110, { align: 'center' });
    doc.text('& GUIA DE IMPLANTAÇÃO', 105, 120, { align: 'center' });

    doc.setDrawColor(255, 255, 255);
    doc.setLineWidth(1.5);
    doc.line(45, 130, 165, 130);

    doc.setFontSize(12);
    doc.setFont('helvetica', 'italic');
    doc.text('Uso Criativo, Pedagógico e de Negócios', 105, 140, { align: 'center' });

    // Informações de rodapé da capa
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(255, 255, 255);
    doc.text('Versão Oficial Master - Edição 2026', 105, 250, { align: 'center' });
    doc.setFont('helvetica', 'normal');
    doc.text('Cineasta Kids Inc. - Direitos Reservados', 105, 260, { align: 'center' });

    // Função de Cabeçalho e Rodapé das páginas de conteúdo
    const addHeaderFooter = (pageTitle: string) => {
      const pageNum = doc.internal.getNumberOfPages();
      
      // Cabeçalho
      doc.setFillColor(primaryColor[0], primaryColor[1], primaryColor[2]);
      doc.rect(0, 0, 210, 25, 'F');
      
      doc.setTextColor(255, 255, 255);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(14);
      doc.text('🎬 CINEASTA KIDS', 15, 16);
      
      doc.setFontSize(10);
      doc.setFont('helvetica', 'normal');
      doc.text(pageTitle, 195, 16, { align: 'right' });
      
      // Rodapé
      doc.setDrawColor(200, 200, 200);
      doc.setLineWidth(0.5);
      doc.line(15, 275, 195, 275);
      
      doc.setTextColor(120, 120, 120);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.text('Manual Didático de Implantação e Operação', 15, 282);
      doc.text(`Página ${pageNum}`, 195, 282, { align: 'right' });
    };

    // --- PÁGINA 2: INTRODUÇÃO E BNCC ---
    doc.addPage();
    addHeaderFooter('1. Introdução & BNCC');
    
    doc.setTextColor(darkColor[0], darkColor[1], darkColor[2]);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(18);
    doc.text('1. Introdução e Proposta Pedagógica', 15, 42);
    
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(11);
    
    const introText = 
      "O Cineasta Kids é um ecossistema digital que une inteligência artificial, " +
      "gamificação e educação para transformar crianças em autoras de suas próprias histórias " +
      "e diretores de seus próprios desenhos animados. O aplicativo foi construído com foco " +
      "no desenvolvimento de habilidades essenciais para o século XXI, estimulando o letramento, " +
      "a escrita criativa e o pensamento computacional.";
    
    const splitIntro = doc.splitTextToSize(introText, 180);
    doc.text(splitIntro, 15, 52);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(14);
    doc.text('Alinhamento com a BNCC (Educação Infantil e Ensino Fundamental)', 15, 88);
    
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10.5);
    const bnccText = 
      "A plataforma está perfeitamente alinhada com as diretrizes da BNCC, " +
      "atendendo diretamente às seguintes competências gerais:\n\n" +
      "• Competência 3 (Repertório Cultural): Ao incentivar a criação e apreciação de manifestações artísticas e narrativas literárias.\n\n" +
      "• Competência 4 (Comunicação): Expressão e partilha de ideias, sentimentos e histórias em diferentes linguagens (verbal, visual e digital).\n\n" +
      "• Competência 5 (Cultura Digital): Uso de tecnologias e inteligência artificial de forma ética, crítica e criativa para produzir conhecimento e expressar-se.";
    
    const splitBncc = doc.splitTextToSize(bnccText, 180);
    doc.text(splitBncc, 15, 98);

    // Destaque decorativo
    doc.setFillColor(lightColor[0], lightColor[1], lightColor[2]);
    doc.rect(15, 175, 180, 45, 'F');
    doc.setDrawColor(primaryColor[0], primaryColor[1], primaryColor[2]);
    doc.setLineWidth(1);
    doc.rect(15, 175, 180, 45, 'S');
    
    doc.setTextColor(primaryColor[0], primaryColor[1], primaryColor[2]);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text('💡 VISÃO PARA INVESTIDORES E PARCEIROS', 20, 185);
    
    doc.setTextColor(darkColor[0], darkColor[1], darkColor[2]);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    const visionText = 
      "O ecossistema apresenta um alto valor agregado para escolas particulares (modelo SaaS B2B) " +
      "e assinaturas familiares (B2C), fornecendo relatórios pedagógicos automáticos e estimulação " +
      "cognitiva baseada em metodologias ativas.";
    const splitVision = doc.splitTextToSize(visionText, 170);
    doc.text(splitVision, 20, 193);

    // --- PÁGINA 3: FLUXO DO ALUNO ---
    doc.addPage();
    addHeaderFooter('2. Manual do Aluno');

    doc.setTextColor(darkColor[0], darkColor[1], darkColor[2]);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(18);
    doc.text('2. Jornada do Pequeno Diretor (Aluno)', 15, 42);

    // Passo 1
    doc.setFontSize(12);
    doc.setFont('helvetica', 'bold');
    doc.text('Passo 1: O Passaporte Mágico (Cadastro & Login)', 15, 55);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    const step1Text = "A jornada inicia com o cadastro. O responsável preenche o nome da criança, e-mail/WhatsApp e senha. O sistema gera uma credencial única que permite salvar as histórias, avatares e progresso na nuvem.";
    doc.text(doc.splitTextToSize(step1Text, 180), 15, 62);

    // Passo 2
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.text('Passo 2: Fábrica de Avatares (Criação de Atores)', 15, 85);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    const step2Text = "O aluno clica em 'Avatares'. Ele pode tirar uma foto na hora (Webcam) ou enviar uma da galeria. A nossa IA processa os traços faciais e os converte em um modelo de desenho animado 3D personalizado, que será o ator principal das histórias!";
    doc.text(doc.splitTextToSize(step2Text, 180), 15, 92);

    // Passo 3
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.text('Passo 3: Escrevendo o Roteiro Mágico', 15, 118);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    const step3Text = "No painel 'Criar História', o aluno seleciona até 3 amigos (seus respectivos avatares criados) e insere uma ideia simples no campo de criação. A inteligência artificial assume o roteiro, elaborando capítulos ilustrados interativos e dinâmicos.";
    doc.text(doc.splitTextToSize(step3Text, 180), 15, 125);

    // Passo 4
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.text('Passo 4: Luz, Câmera e Ação!', 15, 150);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    const step4Text = "Com o roteiro pronto, a criança lê os capítulos ilustrados, ouve a narração interativa (com controle de voz), gera um filme animado em MP4 completo e exporta a história para um livro em PDF de alta definição para impressão física.";
    doc.text(doc.splitTextToSize(step4Text, 180), 15, 157);

    // Decorativo gráfico de passos
    doc.setFillColor(primaryColor[0], primaryColor[1], primaryColor[2]);
    doc.rect(15, 185, 38, 10, 'F');
    doc.rect(60, 185, 38, 10, 'F');
    doc.rect(105, 185, 38, 10, 'F');
    doc.rect(150, 185, 45, 10, 'F');
    
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.text('1. CADASTRO 🎫', 34, 191.5, { align: 'center' });
    doc.text('2. AVATAR 👾', 79, 191.5, { align: 'center' });
    doc.text('3. HISTÓRIA ✍️', 124, 191.5, { align: 'center' });
    doc.text('4. CINEMA/PDF 🎥', 172.5, 191.5, { align: 'center' });

    // --- PÁGINA 4: MODO ESCOLA ---
    doc.addPage();
    addHeaderFooter('3. Modo Escola (Educador)');

    doc.setTextColor(darkColor[0], darkColor[1], darkColor[2]);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(18);
    doc.text('3. O Universo Educativo (Modo Escola)', 15, 42);

    doc.setFontSize(11);
    doc.setFont('helvetica', 'normal');
    const schoolIntro = "Pensado para salas de aula, o Modo Escola permite que colégios adotem o Cineasta Kids como material complementar para aulas de redação, artes e português, gerando engajamento incomparável.";
    doc.text(doc.splitTextToSize(schoolIntro, 180), 15, 52);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.text('A Sala de Aula Virtual Interativa', 15, 75);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    const roomText = "O educador cria uma sala e visualiza um layout dinâmico de carteiras em 3D, onde cada aluno senta-se na sua cadeira digital representada pelo seu próprio avatar de desenho animado. Isso torna a chamada e as tarefas um momento lúdico.";
    doc.text(doc.splitTextToSize(roomText, 180), 15, 83);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.text('Lousa Mágica BNCC', 15, 110);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    const boardText = "Na lousa inteligente, o professor pode ditar temas pedagógicos específicos e o assistente de IA cria fábulas ou lições morais perfeitamente estruturadas de acordo com as habilidades da BNCC para a faixa etária selecionada.";
    doc.text(doc.splitTextToSize(boardText, 180), 15, 118);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.text('Biblioteca Coletiva Escolar', 15, 145);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    const libText = "As histórias criadas pelos alunos de uma mesma turma vão para uma biblioteca privada e compartilhada da escola, onde os colegas podem ler as histórias uns dos outros, promovendo a cooperação e a leitura compartilhada.";
    doc.text(doc.splitTextToSize(libText, 180), 15, 153);

    // --- PÁGINA 5: PLANO DE IMPLANTAÇÃO & SEGURANÇA ---
    doc.addPage();
    addHeaderFooter('4. Hospedagem, Custos & PI');

    doc.setTextColor(darkColor[0], darkColor[1], darkColor[2]);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(18);
    doc.text('4. Hospedagem de Custo Mínimo e Proteção', 15, 42);

    doc.setFontSize(13);
    doc.text('Estratégia de Hospedagem Ultra Econômica', 15, 52);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    const hostingText = 
      "Para lançar o Cineasta Kids com custo praticamente ZERO de infraestrutura:\n\n" +
      "1. Frontend (Interface): Hospedar gratuitamente na Vercel ou Netlify, que oferecem largura de banda excelente sem custos para sites estáticos.\n\n" +
      "2. Banco de Dados e Autenticação: Utilizar o plano gratuito da Supabase (PostgreSQL robusto com 500MB de espaço, mais que suficiente para milhares de usuários e avatares).\n\n" +
      "3. Backend (Servidor Node): Hospedar no Render (plano Free ou Starter de $7/mês) para rodar a lógica da API de IA e gravação de dados de forma estável.";
    doc.text(doc.splitTextToSize(hostingText, 180), 15, 60);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.text('Segurança e Proteção Jurídica (Propriedade Intelectual)', 15, 130);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    const securityText = 
      "Para proteger seu trabalho contra plágio e cópias não autorizadas:\n\n" +
      "• Registro de Marca e Software (INPI): Registrar o nome 'Cineasta Kids' e o código-fonte no Instituto Nacional da Propriedade Industrial (INPI) do Brasil. O registro de programa de computador é rápido, barato e garante proteção internacional.\n\n" +
      "• Licenciamento e Termos de Uso: Adicionar termos de serviço robustos que proíbam explicitamente a engenharia reversa e a cópia de elementos visuais do app.\n\n" +
      "• Ofuscação de Código: Ativar o modo de minificação e ofuscação no build do Vite para tornar impossível a leitura direta do seu código por pessoas mal-intencionadas.";
    doc.text(doc.splitTextToSize(securityText, 180), 15, 138);

    // Assinatura Final
    doc.setTextColor(primaryColor[0], primaryColor[1], primaryColor[2]);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.text('✓ Manual Desenvolvido e Aprovado pela Equipe de Arquitetura Cineasta Kids.', 15, 215);

    // Salvar o arquivo PDF
    doc.save('Manual_Completo_Cineasta_Kids.pdf');
  };

  return (
    <div className="min-h-screen bg-cartoon-blue p-4 md:p-8 font-comic">
      {/* Header */}
      <div className="max-w-4xl mx-auto mb-12 text-center">
        <h1 className="text-6xl text-white text-stroke-black drop-shadow-md mb-4 animate-bounce-slow">
          Guia do Cineasta 🎬
        </h1>
        <p className="text-xl text-white font-bold bg-black/20 inline-block px-4 py-2 rounded-xl">
          Aprenda a usar o aplicativo passo-a-passo!
        </p>
        <div className="mt-8 flex flex-wrap justify-center gap-4">
            <Button onClick={() => navigate(-1)} variant="secondary" className="border-2 shadow-none">
                ⬅️ Voltar
            </Button>
            <Button onClick={handleDownloadPDF} variant="success" className="border-4 border-black font-heading text-lg shadow-cartoon hover:scale-105 active:scale-95 transition-transform">
                📄 Baixar Manual em PDF (Master)
            </Button>
        </div>
      </div>

      <div className="max-w-4xl mx-auto space-y-16">

        {/* PASSO 1: CADASTRO */}
        <Section 
            number="1" 
            title="O Passaporte Mágico (Cadastro)" 
            color="yellow"
            emoji="🎫"
        >
            <p>Antes de começar a diversão, você precisa do seu passaporte! Na tela inicial, escolha <strong>"Criar Conta"</strong>.</p>
            <ul className="list-disc pl-6 space-y-2 mt-2 font-sans font-bold text-gray-700">
                <li>Coloque o nome do seu responsável (Papai ou Mamãe).</li>
                <li>Digite um e-mail válido ou WhatsApp.</li>
                <li>Crie uma senha secreta!</li>
            </ul>
            <TutorialImage 
                src="/print_cadastro.png" 
                label="Tela de Cadastro" 
            />
        </Section>

        {/* PASSO 2: AVATARES */}
        <Section 
            number="2" 
            title="Fábrica de Avatares" 
            color="green"
            emoji="👾"
        >
            <p>Agora vamos criar os atores do seu filme! Clique em <strong>"Avatares"</strong> no menu.</p>
            <p className="mt-2">Você tem duas opções:</p>
            <div className="grid md:grid-cols-2 gap-4 mt-4">
                <div className="bg-white p-4 rounded-xl border-2 border-black">
                    <span className="text-2xl">📸</span> <strong>Câmera:</strong> Tire uma foto na hora fazendo careta!
                </div>
                <div className="bg-white p-4 rounded-xl border-2 border-black">
                    <span className="text-2xl">📂</span> <strong>Galeria:</strong> Escolha uma foto que já existe no computador.
                </div>
            </div>
            <p className="mt-4 text-sm bg-yellow-100 p-2 rounded border border-yellow-500">
                💡 <strong>Dica:</strong> O robô vai transformar sua foto em desenho 3D automaticamente!
            </p>
            <TutorialImage 
                src="/print_avatar.png" 
                label="Tela de Criação de Avatar" 
            />
        </Section>

        {/* PASSO 3: CRIAR HISTÓRIA */}
        <Section 
            number="3" 
            title="Escrevendo o Roteiro" 
            color="pink"
            emoji="✍️"
        >
            <p>Vá para <strong>"Criar História"</strong>. Aqui a mágica acontece!</p>
            <ol className="list-decimal pl-6 space-y-2 mt-4 font-sans font-bold text-gray-700">
                <li>Escolha até 3 amigos (clique nos avatares).</li>
                <li>Escreva sua ideia na caixa de texto. Pode ser qualquer coisa! <br/><em>Ex: "Uma viagem para a lua feita de queijo".</em></li>
                <li>Clique no botão gigante <strong>CRIAR HISTÓRIA</strong>.</li>
            </ol>
            <TutorialImage 
                src="/print_historia.png" 
                label="Tela de Criação de História" 
            />
        </Section>

        {/* PASSO 4: LENDO E OUVINDO */}
        <Section 
            number="4" 
            title="Luz, Câmera, Ação!" 
            color="blue"
            emoji="🍿"
        >
            <p>Sua história ficou pronta! Agora você pode:</p>
            <ul className="list-disc pl-6 space-y-2 mt-2 font-sans font-bold text-gray-700">
                <li>Ler os capítulos ilustrados.</li>
                <li>Clicar em <strong>"🔊 Narrar"</strong> para o computador ler para você.</li>
                <li>Clicar em <strong>"🎥 Gerar Filme"</strong> para criar um vídeo MP4!</li>
                <li>No final, clicar em <strong>"📚 Baixar PDF"</strong> para imprimir seu livro!</li>
            </ul>
            <TutorialImage 
                src="/print_leitura.png" 
                label="Tela de Leitura e Vídeo" 
            />
        </Section>

        {/* EXTRA: MODO ESCOLA */}
        <div className="border-t-4 border-dashed border-black/20 pt-12">
            <Section 
                number="Extra" 
                title="Para Professores (Modo Escola)" 
                color="white"
                emoji="🍎"
            >
                <p>O <strong>Cineasta Kids</strong> também é uma ferramenta de ensino!</p>
                <p className="mt-2">Para acessar:</p>
                <ol className="list-decimal pl-6 space-y-2 mt-2 font-sans text-gray-700">
                    <li>Na tela inicial (antes de logar), clique em <strong>"Acesso do Educador"</strong>.</li>
                    <li>Faça o cadastro da sua Escola.</li>
                    <li>Na <strong>Sala de Aula</strong>, organize os alunos nas cadeiras.</li>
                    <li>Use a <strong>Lousa Mágica</strong> para criar fábulas educativas baseadas na BNCC.</li>
                </ol>
                <TutorialImage 
                    src="/print_escola.png" 
                    label="Tela da Sala de Aula" 
                />
            </Section>
        </div>

        {/* RODAPÉ */}
        <div className="text-center pb-12">
            <h3 className="font-heading text-3xl text-white text-stroke-black mb-6">Pronto para começar?</h3>
            <Link to="/auth">
                <Button size="lg" variant="success" className="animate-pulse">
                    🚀 IR PARA O APLICATIVO
                </Button>
            </Link>
        </div>

      </div>
    </div>
  );
};

// Componentes Auxiliares

const Section: React.FC<{number: string, title: string, color: any, emoji: string, children: React.ReactNode}> = ({ number, title, color, emoji, children }) => (
    <Card color={color} className="relative overflow-visible">
        <div className="absolute -top-6 -left-6 w-16 h-16 bg-black text-white rounded-full flex items-center justify-center font-comic text-3xl border-4 border-white shadow-lg transform -rotate-12 z-10">
            {number}
        </div>
        <div className="ml-8">
            <h2 className="font-heading text-3xl mb-4 flex items-center gap-2">
                <span className="text-4xl">{emoji}</span> {title}
            </h2>
            <div className="text-lg leading-relaxed">
                {children}
            </div>
        </div>
    </Card>
);

// Componente de imagem inteligente
// Se não encontrar o arquivo no computador, usa uma imagem da internet (Fallback)
const TutorialImage: React.FC<{src: string, label: string}> = ({ src, label }) => {
    const [imgSrc, setImgSrc] = useState(src);
    const [hasError, setHasError] = useState(false);

    const handleError = () => {
        // Se der erro ao carregar o arquivo local, tenta o fallback da web
        if (!hasError && FALLBACK_IMAGES[src]) {
            setImgSrc(FALLBACK_IMAGES[src]);
            setHasError(true); 
        }
    };

    return (
        <div className="mt-6 rounded-xl border-4 border-black overflow-hidden shadow-lg transform rotate-1 hover:rotate-0 transition-transform bg-white relative group">
            <img 
                src={imgSrc} 
                alt={label} 
                className="w-full h-auto object-cover max-h-80"
                onError={handleError}
                loading="lazy"
            />
            
            {hasError && (
                <div className="absolute bottom-0 left-0 right-0 bg-black/70 text-white text-[10px] p-2 text-center opacity-0 group-hover:opacity-100 transition-opacity">
                    (Imagem ilustrativa. Adicione o arquivo '{src}' na pasta 'public' para ver o original)
                </div>
            )}
        </div>
    );
};

export default Tutorial;