// Seed de desenvolvimento do ENADE Classroom.
// R3 (volume e robustez): o seed deixou de ser "o minimo pra abrir o app" e passou a ser um
// AMBIENTE DE VOLUME REAL: 45 alunos, 38 questoes nos 4 assuntos (4 delas discursivas) e a
// turma "Preparatório ENADE" com 3 provas de prazo VENCIDO, uma delas mista e com as
// discursivas JA corrigidas. As tentativas entregues cobrem 40+ alunos com notas espalhadas
// (alguns alunos deliberadamente nao fizeram cada prova).
// R5: na prova mista (P3), 3 alunos ficam com as discursivas SEM correcao, para a fila de
// correcao do professor nascer com trabalho de verdade em vez de vazia.
//
// IDEMPOTENCIA: rodar o seed N vezes nao duplica nada e nao regrava tentativa existente.
// Chaves usadas: email do usuario, codigo da oferta, codigo_convite da turma, par
// (assunto, enunciado) da questao, par (turma, titulo) da prova, par (prova, aluno) da
// tentativa. Toda geracao de resposta/nota e DETERMINISTICA (funcao dos indices), entao o
// banco resultante e sempre o mesmo, sem Math.random.
import { PrismaClient, TipoUsuario, StatusInscricao, TipoQuestao, StatusProva, StatusTentativa, Prisma } from '@prisma/client'
import bcrypt from 'bcryptjs'
// H5 · a senha do seed vem de SEED_PASSWORD; sem override, cai no default de dev 'senha123'
// (definido em senha-seed.ts). Esse default vale SO para ambiente local. Defina SEED_PASSWORD
// em qualquer ambiente exposto.
import { senhaSeed } from './senha-seed'

const prisma = new PrismaClient()

// ---------------------------------------------------------------------------
// Questoes do banco · formato compacto (enunciado, alternativas com justificativa, correta).
// `discursiva` troca as alternativas por uma resposta_esperada (guia de correcao).
// ---------------------------------------------------------------------------
type AlternativaSeed = { texto: string; justificativa: string }
type QuestaoSeed = {
  assunto_idx: number
  enunciado: string
  fonte?: string | null
  // multipla escolha: 4 alternativas + indice (1-based) da correta
  alts?: AlternativaSeed[]
  correta?: number
  // discursiva: guia de correcao
  resposta_esperada?: string
}

const DIAS = 24 * 60 * 60 * 1000

async function main() {
  const senhaHash = await bcrypt.hash(senhaSeed(process.env), 10)

  // Curso e ofertas (idempotente: upsert pelo codigo unico da oferta).
  const curso =
    (await prisma.curso.findFirst({ where: { nome: 'Engenharia de Computacao' } })) ??
    (await prisma.curso.create({ data: { nome: 'Engenharia de Computacao' } }))

  const ofertaMatutino = await prisma.cursoOferta.upsert({
    where: { codigo: 'ECM01' },
    update: {},
    create: { curso_id: curso.id, turno: 'matutino', codigo: 'ECM01' },
  })

  const ofertaNoturno = await prisma.cursoOferta.upsert({
    where: { codigo: 'ECN01' },
    update: {},
    create: { curso_id: curso.id, turno: 'noturno', codigo: 'ECN01' },
  })

  // Professor (idempotente pelo email unico).
  const usuarioProfessor = await prisma.usuario.upsert({
    where: { email: 'prof@uea.edu.br' },
    update: {},
    create: {
      nome: 'Professor Teste',
      email: 'prof@uea.edu.br',
      senha_hash: senhaHash,
      tipo: TipoUsuario.professor,
    },
  })

  await prisma.professor.upsert({
    where: { usuario_id: usuarioProfessor.id },
    update: {},
    create: { usuario_id: usuarioProfessor.id },
  })

  // Aluna seed original (mantida para os fluxos de teste).
  const usuarioAluno = await prisma.usuario.upsert({
    where: { email: 'aluna@uea.edu.br' },
    update: {},
    create: {
      nome: 'Aluna Teste',
      email: 'aluna@uea.edu.br',
      senha_hash: senhaHash,
      tipo: TipoUsuario.aluno,
    },
  })

  const aluno = await prisma.aluno.upsert({
    where: { usuario_id: usuarioAluno.id },
    update: {},
    create: {
      usuario_id: usuarioAluno.id,
      matricula: '2318080001',
      curso_oferta_id: ofertaMatutino.id,
    },
  })

  // Materia e turma (idempotente: turma pelo codigo_convite unico).
  const materia =
    (await prisma.materia.findFirst({ where: { codigo: 'TEC-301', curso_id: curso.id } })) ??
    (await prisma.materia.create({
      data: { curso_id: curso.id, nome: 'Engenharia de Software', codigo: 'TEC-301' },
    }))

  const turma = await prisma.turma.upsert({
    where: { codigo_convite: '8KQ2ZP' },
    update: {},
    create: {
      materia_id: materia.id,
      professor_id: usuarioProfessor.id,
      codigo_convite: '8KQ2ZP',
      periodo: '2026.2',
    },
  })

  // Inscricao da aluna seed (idempotente pelo par unico aluno+turma).
  await prisma.inscricao.upsert({
    where: { aluno_id_turma_id: { aluno_id: aluno.usuario_id, turma_id: turma.id } },
    update: {},
    create: {
      aluno_id: aluno.usuario_id,
      turma_id: turma.id,
      status: StatusInscricao.ativa,
    },
  })

  // Assuntos (idempotente pelo par unico curso+nome).
  const nomesAssuntos = [
    'Estruturas de Dados',
    'Programacao Orientada a Objetos',
    'Redes de Computadores',
    'Banco de Dados',
  ]

  const assuntos = await Promise.all(
    nomesAssuntos.map((nome) =>
      prisma.assunto.upsert({
        where: { curso_id_nome: { curso_id: curso.id, nome } },
        update: {},
        create: { curso_id: curso.id, nome },
      })
    )
  )

  // -------------------------------------------------------------------------
  // BANCO DE QUESTOES · 38 questoes (34 multipla escolha + 4 discursivas), 9 a 10 por assunto.
  // As 10 primeiras sao as originais do seed (nao mexer: a de AVL e a ancora do e2e de CRUD,
  // e a P1 abaixo e montada exatamente com elas). Da 11 em diante e o volume da R3.
  // Nenhum assunto passa de 20 questoes de proposito: o e2e do banco filtra por assunto e
  // compara com a pagina inteira (20 por pagina).
  // -------------------------------------------------------------------------
  const questoesSeed: QuestaoSeed[] = [
    // ---------------- originais (1-10) ----------------
    {
      assunto_idx: 0,
      enunciado: 'Qual estrutura de dados e mais adequada para implementar uma fila de prioridade?',
      fonte: 'ENADE 2023',
      correta: 2,
      alts: [
        { texto: 'Lista encadeada simples', justificativa: 'Inserir em posicao correta e O(n) e remover e O(1), mas nao e otimo para prioridade dinamica.' },
        { texto: 'Heap binario', justificativa: 'O heap garante insercao e remocao em O(log n) e consulta ao maximo/minimo em O(1).' },
        { texto: 'Pilha (stack)', justificativa: 'A pilha opera em LIFO, sem conceito de prioridade.' },
        { texto: 'Array nao ordenado', justificativa: 'Remocao do maximo exige busca linear O(n).' },
      ],
    },
    {
      assunto_idx: 0,
      enunciado: 'Em uma arvore AVL, qual e o fator de balanceamento maximo permitido para cada no?',
      fonte: null,
      correta: 2,
      alts: [
        { texto: '0', justificativa: 'Fator 0 indicaria arvore perfeitamente balanceada, o que nao e obrigatorio em AVL.' },
        { texto: '1', justificativa: 'A propriedade AVL exige que |h(esq) - h(dir)| <= 1 para todo no.' },
        { texto: '2', justificativa: 'Fator 2 ja indicaria desbalanceamento e exigiria rotacao.' },
        { texto: 'Ilimitado', justificativa: 'Sem limite a arvore degenera em lista ligada.' },
      ],
    },
    {
      assunto_idx: 1,
      enunciado: 'Qual principio do SOLID afirma que uma classe deve ter apenas uma razao para mudar?',
      fonte: 'ENADE 2023',
      correta: 3,
      alts: [
        { texto: 'Open/Closed Principle', justificativa: 'OCP diz que entidades devem estar abertas para extensao e fechadas para modificacao.' },
        { texto: 'Liskov Substitution Principle', justificativa: 'LSP trata de substituicao de tipos em hierarquias de heranca.' },
        { texto: 'Single Responsibility Principle', justificativa: 'SRP define que cada classe deve ter uma unica responsabilidade, portanto uma unica razao para mudar.' },
        { texto: 'Dependency Inversion Principle', justificativa: 'DIP trata da dependencia sobre abstracoes, nao sobre implementacoes concretas.' },
      ],
    },
    {
      assunto_idx: 1,
      enunciado: 'Em POO, o que e polimorfismo de subtype?',
      fonte: null,
      correta: 2,
      alts: [
        { texto: 'Definir multiplos construtores com assinaturas diferentes', justificativa: 'Isso e sobrecarga (overloading), uma forma de polimorfismo parametrico, nao de subtype.' },
        { texto: 'Uma variavel do tipo base pode referenciar objetos de tipos derivados e o metodo correto e selecionado em tempo de execucao', justificativa: 'Polimorfismo de subtype (inclusao) e exatamente o dispatch dinamico via heranca ou interfaces.' },
        { texto: 'Dois objetos do mesmo tipo respondem identicamente a toda mensagem', justificativa: 'Isso descreveria objetos sem diferencas de estado, nao polimorfismo.' },
        { texto: 'A classe filho herda todos os atributos privados da classe pai', justificativa: 'Atributos privados nao sao acessiveis na subclasse, apenas herdados via getters/setters.' },
      ],
    },
    {
      assunto_idx: 2,
      enunciado: 'Qual protocolo opera na camada de transporte e oferece entrega confiavel com controle de fluxo?',
      fonte: 'ENADE 2023',
      correta: 3,
      alts: [
        { texto: 'IP', justificativa: 'IP opera na camada de rede e nao oferece confiabilidade.' },
        { texto: 'UDP', justificativa: 'UDP opera na camada de transporte, mas nao oferece entrega confiavel.' },
        { texto: 'TCP', justificativa: 'TCP usa handshake de tres vias, numeros de sequencia, ACKs e janela deslizante para entrega confiavel e controle de fluxo.' },
        { texto: 'ARP', justificativa: 'ARP opera entre camadas 2 e 3 para resolucao de enderecos MAC.' },
      ],
    },
    {
      assunto_idx: 2,
      enunciado: 'O que e o modelo OSI e quantas camadas ele possui?',
      fonte: null,
      correta: 3,
      alts: [
        { texto: 'Modelo de referencia com 4 camadas (TCP/IP)', justificativa: 'Quatro camadas correspondem ao modelo TCP/IP, nao ao OSI.' },
        { texto: 'Modelo de referencia com 5 camadas', justificativa: 'Cinco camadas e uma variante hibrida usada em alguns livros didaticos.' },
        { texto: 'Modelo de referencia com 7 camadas', justificativa: 'OSI (Open Systems Interconnection) define 7 camadas: fisica, enlace, rede, transporte, sessao, apresentacao e aplicacao.' },
        { texto: 'Protocolo de roteamento com 3 niveis', justificativa: 'OSI e um modelo de referencia, nao um protocolo de roteamento.' },
      ],
    },
    {
      assunto_idx: 3,
      enunciado: 'O que e uma transacao ACID em banco de dados?',
      fonte: null,
      correta: 3,
      alts: [
        { texto: 'Um conjunto de operacoes que pode ser parcialmente confirmado', justificativa: 'ACID exige atomicidade: tudo ou nada, sem confirmacao parcial.' },
        { texto: 'Um indice especial para aceleracar consultas complexas', justificativa: 'ACID nao se refere a indexacao, mas a propriedades de transacoes.' },
        { texto: 'Conjunto de operacoes com Atomicidade, Consistencia, Isolamento e Durabilidade', justificativa: 'ACID garante que transacoes sejam atomicas, que o banco permeca consistente, que transacoes nao interfiram entre si e que commits sobrevivam a falhas.' },
        { texto: 'Algoritmo de compressao de dados para storage eficiente', justificativa: 'ACID nao tem relacao com compressao de dados.' },
      ],
    },
    {
      assunto_idx: 3,
      enunciado: 'Qual forma normal elimina dependencias transitivas entre atributos nao-chave?',
      fonte: 'ENADE 2023',
      correta: 3,
      alts: [
        { texto: 'Primeira Forma Normal (1FN)', justificativa: '1FN elimina grupos repetitivos e garante atomicidade dos atributos.' },
        { texto: 'Segunda Forma Normal (2FN)', justificativa: '2FN elimina dependencias parciais em relacao a chave primaria composta.' },
        { texto: 'Terceira Forma Normal (3FN)', justificativa: '3FN exige que todo atributo nao-chave dependa apenas da chave primaria, eliminando dependencias transitivas.' },
        { texto: 'Forma Normal de Boyce-Codd (BCNF)', justificativa: 'BCNF e mais restritiva que 3FN e trata determinantes que nao sao superchaves.' },
      ],
    },
    {
      assunto_idx: 0,
      enunciado: 'Qual e a complexidade de tempo esperada para busca em uma tabela hash bem implementada?',
      fonte: null,
      correta: 4,
      alts: [
        { texto: 'O(n)', justificativa: 'O(n) ocorre no pior caso com muitas colisoes, nao no caso medio.' },
        { texto: 'O(log n)', justificativa: 'O(log n) e tipico de arvores balanceadas, nao de tabelas hash.' },
        { texto: 'O(n log n)', justificativa: 'O(n log n) e comum em algoritmos de ordenacao, nao em busca em hash.' },
        { texto: 'O(1)', justificativa: 'Com boa funcao de hash e fator de carga controlado, a busca e O(1) amortizado.' },
      ],
    },
    {
      assunto_idx: 1,
      enunciado: 'O que diferencia uma classe abstrata de uma interface em linguagens como Java?',
      fonte: null,
      correta: 2,
      alts: [
        { texto: 'Classes abstratas nao podem ter metodos; interfaces podem', justificativa: 'E o contrario: classes abstratas podem ter metodos concretos; interfaces (antes do Java 8) so tinham abstratos.' },
        { texto: 'Uma classe pode implementar multiplas interfaces mas herdar de apenas uma classe abstrata', justificativa: 'Java nao suporta heranca multipla de classes, mas permite implementacao de multiplas interfaces, permitindo composicao flexivel de comportamento.' },
        { texto: 'Interfaces tem construtores; classes abstratas nao', justificativa: 'Interfaces nao tem construtores; classes abstratas podem ter.' },
        { texto: 'Classes abstratas nao podem ser referenciadas por variaveis', justificativa: 'Variaveis do tipo de uma classe abstrata ou interface sao usadas regularmente para polimorfismo.' },
      ],
    },

    // ---------------- volume R3 · Estruturas de Dados (+7: 6 objetivas + 1 discursiva) ------
    {
      assunto_idx: 0,
      enunciado: 'Qual é a complexidade de pior caso do algoritmo Quicksort?',
      fonte: 'ENADE 2021',
      correta: 3,
      alts: [
        { texto: 'O(n)', justificativa: 'Nenhum algoritmo de ordenação por comparação alcança O(n) no pior caso.' },
        { texto: 'O(n log n)', justificativa: 'O(n log n) é o caso médio do Quicksort, com pivô bem escolhido.' },
        { texto: 'O(n²)', justificativa: 'Com pivô sempre no extremo (lista já ordenada, por exemplo), as partições ficam degeneradas e o custo vira O(n²).' },
        { texto: 'O(log n)', justificativa: 'O(log n) é o custo do espaço de pilha na recursão, não o de tempo.' },
      ],
    },
    {
      assunto_idx: 0,
      enunciado: 'Em uma lista duplamente encadeada, qual é o custo de remover um nó cujo ponteiro já é conhecido?',
      fonte: null,
      correta: 1,
      alts: [
        { texto: 'O(1)', justificativa: 'Com o ponteiro em mãos basta religar anterior e próximo, sem percorrer a lista.' },
        { texto: 'O(log n)', justificativa: 'Não há divisão do problema pela metade em uma lista encadeada.' },
        { texto: 'O(n)', justificativa: 'O(n) seria o custo se fosse preciso localizar o nó antes de remover.' },
        { texto: 'O(n log n)', justificativa: 'Esse custo é típico de ordenação, não de remoção pontual.' },
      ],
    },
    {
      assunto_idx: 0,
      enunciado: 'Qual percurso em árvore binária de busca visita os elementos em ordem crescente?',
      fonte: null,
      correta: 2,
      alts: [
        { texto: 'Pré-ordem (raiz, esquerda, direita)', justificativa: 'Pré-ordem serve para clonar a árvore ou serializar a estrutura, não para ordenar.' },
        { texto: 'Em ordem (esquerda, raiz, direita)', justificativa: 'Na BST, tudo à esquerda é menor e tudo à direita é maior, então o percurso em ordem sai crescente.' },
        { texto: 'Pós-ordem (esquerda, direita, raiz)', justificativa: 'Pós-ordem é usado para liberar memória ou avaliar expressões, não para ordenar.' },
        { texto: 'Em largura (nível a nível)', justificativa: 'O percurso em largura respeita a profundidade, não a ordem das chaves.' },
      ],
    },
    {
      assunto_idx: 0,
      enunciado: 'Qual estrutura é a base natural para implementar a busca em profundidade (DFS) de forma iterativa?',
      fonte: null,
      correta: 4,
      alts: [
        { texto: 'Fila (FIFO)', justificativa: 'A fila produz busca em largura (BFS), não em profundidade.' },
        { texto: 'Heap binário', justificativa: 'O heap é usado em algoritmos de caminho mínimo, como Dijkstra.' },
        { texto: 'Tabela hash', justificativa: 'A tabela hash serve para marcar visitados, mas não define a ordem de visita.' },
        { texto: 'Pilha (LIFO)', justificativa: 'A pilha reproduz exatamente o empilhamento da recursão, aprofundando antes de retroceder.' },
      ],
    },
    {
      assunto_idx: 0,
      enunciado: 'Qual técnica de tratamento de colisão em tabelas hash armazena os elementos colididos em listas ligadas?',
      fonte: 'ENADE 2019',
      correta: 1,
      alts: [
        { texto: 'Encadeamento separado', justificativa: 'Cada posição do vetor guarda uma lista com todos os elementos que caíram naquele índice.' },
        { texto: 'Sondagem linear', justificativa: 'Na sondagem linear o elemento vai para a próxima posição livre do próprio vetor.' },
        { texto: 'Sondagem quadrática', justificativa: 'Também é endereçamento aberto: o deslocamento cresce quadraticamente dentro do vetor.' },
        { texto: 'Hash duplo', justificativa: 'Usa uma segunda função de hash para calcular o passo, ainda dentro do próprio vetor.' },
      ],
    },
    {
      assunto_idx: 0,
      enunciado: 'Uma fila circular implementada sobre um vetor de tamanho N armazena, no máximo, quantos elementos quando se reserva uma posição vazia para distinguir cheia de vazia?',
      fonte: null,
      correta: 2,
      alts: [
        { texto: 'N', justificativa: 'Com N elementos os ponteiros de início e fim coincidem e não há como distinguir fila cheia de vazia.' },
        { texto: 'N - 1', justificativa: 'Reservando uma posição vazia, a condição de cheia (fim + 1 == início) fica distinta da de vazia (início == fim).' },
        { texto: 'N / 2', justificativa: 'Não há desperdício de metade do vetor em fila circular.' },
        { texto: 'N + 1', justificativa: 'Um vetor de tamanho N nunca comporta mais que N posições.' },
      ],
    },
    {
      assunto_idx: 0,
      enunciado:
        'Explique por que uma árvore binária de busca pode degenerar em uma lista ligada e descreva o que uma árvore AVL faz para impedir isso. Cite o impacto na complexidade da busca nos dois casos.',
      fonte: 'ENADE 2022 (adaptada)',
      resposta_esperada:
        'Espera-se: (1) a BST degenera quando as chaves são inseridas em ordem crescente ou decrescente, fazendo todo nó ter só um filho, e a altura vira O(n); (2) a AVL mantém o fator de balanceamento de cada nó em -1, 0 ou 1 e aplica rotações (simples ou duplas) após inserção/remoção; (3) busca em BST degenerada é O(n), em AVL é O(log n) garantido. Resposta completa cita rotação e a garantia de altura logarítmica.',
    },

    // ---------------- volume R3 · POO (+7: 6 objetivas + 1 discursiva) ----------------------
    {
      assunto_idx: 1,
      enunciado: 'O que caracteriza o encapsulamento em orientação a objetos?',
      fonte: null,
      correta: 2,
      alts: [
        { texto: 'Permitir que uma classe herde comportamento de outra', justificativa: 'Isso descreve herança, não encapsulamento.' },
        { texto: 'Esconder o estado interno do objeto e expor apenas operações controladas', justificativa: 'O encapsulamento protege os invariantes do objeto: quem usa depende da interface pública, não da representação interna.' },
        { texto: 'Permitir que o mesmo método tenha comportamentos diferentes conforme o tipo', justificativa: 'Isso é polimorfismo.' },
        { texto: 'Representar apenas os detalhes essenciais do domínio', justificativa: 'Isso é abstração, um conceito relacionado mas distinto.' },
      ],
    },
    {
      assunto_idx: 1,
      enunciado: 'Qual padrão de projeto garante que uma classe tenha uma única instância e um ponto global de acesso a ela?',
      fonte: 'ENADE 2021',
      correta: 3,
      alts: [
        { texto: 'Factory Method', justificativa: 'O Factory Method delega a criação de objetos às subclasses, sem limitar a quantidade de instâncias.' },
        { texto: 'Observer', justificativa: 'O Observer notifica dependentes sobre mudanças de estado.' },
        { texto: 'Singleton', justificativa: 'O Singleton controla a própria instanciação e devolve sempre a mesma instância.' },
        { texto: 'Strategy', justificativa: 'O Strategy troca algoritmos intercambiáveis em tempo de execução.' },
      ],
    },
    {
      assunto_idx: 1,
      enunciado: 'Qual princípio do SOLID afirma que subclasses devem poder substituir suas superclasses sem quebrar o programa?',
      fonte: null,
      correta: 3,
      alts: [
        { texto: 'Interface Segregation Principle', justificativa: 'O ISP diz que nenhum cliente deve depender de métodos que não usa.' },
        { texto: 'Open/Closed Principle', justificativa: 'O OCP trata de extensão sem modificação do código existente.' },
        { texto: 'Liskov Substitution Principle', justificativa: 'O LSP exige que o subtipo preserve o contrato do supertipo: pré-condições não podem ser fortalecidas nem pós-condições enfraquecidas.' },
        { texto: 'Dependency Inversion Principle', justificativa: 'O DIP trata de depender de abstrações em vez de implementações concretas.' },
      ],
    },
    {
      assunto_idx: 1,
      enunciado: 'Qual é a diferença entre composição e herança na modelagem orientada a objetos?',
      fonte: null,
      correta: 1,
      alts: [
        { texto: 'Composição descreve uma relação "tem um" com acoplamento em tempo de execução; herança descreve "é um" e acopla em tempo de compilação', justificativa: 'A composição permite trocar a parte colaboradora em execução; a herança fixa a hierarquia e expõe a subclasse a mudanças na superclasse.' },
        { texto: 'Composição e herança são sinônimos em linguagens modernas', justificativa: 'São mecanismos distintos, com efeitos de acoplamento bem diferentes.' },
        { texto: 'Herança permite reutilizar código sem criar dependência entre as classes', justificativa: 'A herança cria justamente a dependência mais forte entre duas classes.' },
        { texto: 'Composição só pode ser usada entre classes abstratas', justificativa: 'Composição funciona com qualquer tipo, concreto ou abstrato.' },
      ],
    },
    {
      assunto_idx: 1,
      enunciado: 'Em Java, o que ocorre quando uma subclasse declara um método com a mesma assinatura de um método da superclasse?',
      fonte: null,
      correta: 2,
      alts: [
        { texto: 'Sobrecarga (overloading)', justificativa: 'Sobrecarga exige assinaturas diferentes na mesma classe.' },
        { texto: 'Sobrescrita (overriding)', justificativa: 'Mesma assinatura em uma subclasse substitui a implementação herdada; a escolha é feita em tempo de execução pelo tipo real do objeto.' },
        { texto: 'Erro de compilação', justificativa: 'É um recurso previsto na linguagem, não um erro.' },
        { texto: 'Ocultação do método estático', justificativa: 'Isso só ocorre com métodos estáticos, que não participam do dispatch dinâmico.' },
      ],
    },
    {
      assunto_idx: 1,
      enunciado: 'Qual dos itens abaixo é um sinal claro de violação do princípio da responsabilidade única (SRP)?',
      fonte: 'ENADE 2019',
      correta: 4,
      alts: [
        { texto: 'Uma classe com dois construtores', justificativa: 'Construtores diferentes são apenas formas alternativas de criar o objeto.' },
        { texto: 'Uma interface com um único método', justificativa: 'Interface pequena é justamente o que o ISP recomenda.' },
        { texto: 'Uma classe que implementa duas interfaces relacionadas ao mesmo papel', justificativa: 'Implementar interfaces do mesmo papel não multiplica as razões de mudança.' },
        { texto: 'Uma classe que valida dados, grava no banco e formata o relatório de saída', justificativa: 'São três razões independentes para a classe mudar: regra de validação, esquema do banco e formato do relatório.' },
      ],
    },
    {
      assunto_idx: 1,
      enunciado:
        'Um sistema de pagamentos precisa aceitar cartão, boleto e Pix, e novas formas devem entrar sem alterar o código já existente. Explique qual princípio do SOLID orienta esse desenho e descreva, em linhas gerais, como você estruturaria as classes.',
      fonte: null,
      resposta_esperada:
        'Espera-se: (1) identificar o Open/Closed Principle (aberto para extensão, fechado para modificação), podendo citar também DIP; (2) propor uma abstração comum (interface FormaDePagamento ou similar) com implementações por meio de pagamento; (3) mostrar que o cliente depende da abstração e que uma forma nova é uma classe nova, sem editar as existentes; (4) mencionar o ponto de escolha da implementação (fábrica, injeção de dependência ou registro). Citar o padrão Strategy é um plus, não obrigatório.',
    },

    // ---------------- volume R3 · Redes (+7: 6 objetivas + 1 discursiva) --------------------
    {
      assunto_idx: 2,
      enunciado: 'Qual protocolo é responsável por traduzir nomes de domínio em endereços IP?',
      fonte: null,
      correta: 3,
      alts: [
        { texto: 'DHCP', justificativa: 'O DHCP distribui configuração de rede (IP, máscara, gateway) aos hosts.' },
        { texto: 'ARP', justificativa: 'O ARP resolve endereço IP para endereço MAC dentro da mesma rede local.' },
        { texto: 'DNS', justificativa: 'O DNS é a base hierárquica e distribuída que resolve nomes em endereços IP.' },
        { texto: 'ICMP', justificativa: 'O ICMP transporta mensagens de controle e erro, como as usadas pelo ping.' },
      ],
    },
    {
      assunto_idx: 2,
      enunciado: 'Quantos endereços de host utilizáveis existem em uma sub-rede IPv4 com máscara /26?',
      fonte: 'ENADE 2021',
      correta: 2,
      alts: [
        { texto: '64', justificativa: '64 é o total de endereços do bloco, incluindo rede e broadcast.' },
        { texto: '62', justificativa: '2^(32-26) = 64 endereços, menos o de rede e o de broadcast, restam 62 utilizáveis.' },
        { texto: '30', justificativa: '30 corresponde a uma máscara /27.' },
        { texto: '126', justificativa: '126 corresponde a uma máscara /25.' },
      ],
    },
    {
      assunto_idx: 2,
      enunciado: 'Em que camada do modelo OSI atua um switch Ethernet tradicional?',
      fonte: null,
      correta: 2,
      alts: [
        { texto: 'Camada física (1)', justificativa: 'Quem só repete sinal elétrico na camada 1 é o hub, não o switch.' },
        { texto: 'Camada de enlace (2)', justificativa: 'O switch comuta quadros usando a tabela de endereços MAC, que é informação de camada 2.' },
        { texto: 'Camada de rede (3)', justificativa: 'Roteadores atuam na camada 3, decidindo por endereço IP.' },
        { texto: 'Camada de transporte (4)', justificativa: 'A camada 4 é onde vivem TCP e UDP, não o encaminhamento de quadros.' },
      ],
    },
    {
      assunto_idx: 2,
      enunciado: 'Qual é a função do handshake de três vias do TCP?',
      fonte: null,
      correta: 1,
      alts: [
        { texto: 'Estabelecer a conexão sincronizando os números de sequência iniciais dos dois lados', justificativa: 'SYN, SYN-ACK e ACK sincronizam os números de sequência e confirmam que ambos os lados podem enviar e receber.' },
        { texto: 'Criptografar o conteúdo transmitido', justificativa: 'Criptografia é responsabilidade do TLS, uma camada acima.' },
        { texto: 'Descobrir o endereço MAC do destino', justificativa: 'Essa é a função do ARP, na camada de enlace.' },
        { texto: 'Fragmentar o datagrama conforme o MTU do enlace', justificativa: 'A fragmentação é tratada pelo IP e pelo Path MTU Discovery.' },
      ],
    },
    {
      assunto_idx: 2,
      enunciado: 'Qual afirmação sobre UDP está correta?',
      fonte: 'ENADE 2019',
      correta: 4,
      alts: [
        { texto: 'Garante a entrega ordenada dos pacotes', justificativa: 'O UDP não numera nem reordena: quem precisa de ordem trata na aplicação ou usa TCP.' },
        { texto: 'Implementa controle de congestionamento', justificativa: 'O UDP não reage a perdas nem reduz a taxa de envio.' },
        { texto: 'Estabelece conexão antes de enviar dados', justificativa: 'O UDP é não orientado a conexão: envia o datagrama direto.' },
        { texto: 'Tem cabeçalho menor e menor latência, útil para streaming e DNS', justificativa: 'Com apenas 8 bytes de cabeçalho e sem handshake, o UDP é adequado quando latência importa mais que confiabilidade.' },
      ],
    },
    {
      assunto_idx: 2,
      enunciado: 'O que o NAT (Network Address Translation) resolve em uma rede doméstica típica?',
      fonte: null,
      correta: 3,
      alts: [
        { texto: 'Criptografa o tráfego entre a rede interna e a internet', justificativa: 'NAT não é mecanismo de criptografia; isso seria uma VPN.' },
        { texto: 'Aumenta a velocidade do enlace de saída', justificativa: 'NAT não altera a capacidade do enlace.' },
        { texto: 'Permite que vários hosts com endereços privados compartilhem um único endereço público', justificativa: 'O roteador reescreve endereço e porta de origem, mantendo uma tabela de tradução por conexão.' },
        { texto: 'Substitui o DNS na resolução de nomes', justificativa: 'NAT trabalha com endereços, não com nomes.' },
      ],
    },
    {
      assunto_idx: 2,
      enunciado:
        'Uma aplicação de videoconferência escolheu UDP em vez de TCP. Justifique tecnicamente essa decisão e explique quais responsabilidades passam a ser da aplicação por causa dela.',
      fonte: null,
      resposta_esperada:
        'Espera-se: (1) o TCP retransmite pacotes perdidos e mantém ordem, o que introduz atraso e head-of-line blocking, inaceitável em tempo real, onde quadro atrasado é quadro inútil; (2) o UDP entrega o que chega, quando chega, favorecendo latência baixa; (3) a aplicação passa a tratar perda (ocultação de erro, FEC), ordenação/jitter (buffer de reprodução com números de sequência, tipicamente via RTP) e controle de taxa/congestionamento próprio. Resposta completa cita ao menos perda, jitter e controle de taxa.',
    },

    // ---------------- volume R3 · Banco de Dados (+7: 6 objetivas + 1 discursiva) -----------
    {
      assunto_idx: 3,
      enunciado: 'Qual comando SQL remove todas as linhas de uma tabela mantendo a estrutura, sem registrar cada linha no log de forma individual?',
      fonte: null,
      correta: 2,
      alts: [
        { texto: 'DELETE FROM tabela', justificativa: 'O DELETE remove linha a linha, aciona gatilhos e registra cada remoção.' },
        { texto: 'TRUNCATE TABLE tabela', justificativa: 'O TRUNCATE desaloca as páginas de dados de uma vez, sendo bem mais rápido que o DELETE em tabelas grandes.' },
        { texto: 'DROP TABLE tabela', justificativa: 'O DROP elimina também a estrutura da tabela.' },
        { texto: 'ALTER TABLE tabela CLEAR', justificativa: 'Esse comando não existe no SQL padrão.' },
      ],
    },
    {
      assunto_idx: 3,
      enunciado: 'Qual tipo de junção retorna todas as linhas da tabela à esquerda, mesmo sem correspondência na tabela à direita?',
      fonte: 'ENADE 2021',
      correta: 2,
      alts: [
        { texto: 'INNER JOIN', justificativa: 'O INNER JOIN devolve apenas os pares que casam nas duas tabelas.' },
        { texto: 'LEFT OUTER JOIN', justificativa: 'Preserva todas as linhas da esquerda e preenche com NULL as colunas da direita quando não há correspondência.' },
        { texto: 'RIGHT OUTER JOIN', justificativa: 'Preserva a tabela da direita, não a da esquerda.' },
        { texto: 'CROSS JOIN', justificativa: 'O CROSS JOIN gera o produto cartesiano, sem condição de junção.' },
      ],
    },
    {
      assunto_idx: 3,
      enunciado: 'Qual é o principal efeito de criar um índice em uma coluna muito consultada?',
      fonte: null,
      correta: 3,
      alts: [
        { texto: 'Reduz o espaço ocupado pela tabela', justificativa: 'O índice é uma estrutura adicional: ocupa mais espaço, não menos.' },
        { texto: 'Acelera igualmente leituras e escritas', justificativa: 'Escritas ficam mais lentas: cada INSERT ou UPDATE precisa manter o índice.' },
        { texto: 'Acelera as consultas que filtram por aquela coluna, ao custo de escrita mais lenta e mais espaço', justificativa: 'O índice troca custo de escrita e armazenamento por busca logarítmica em vez de varredura completa.' },
        { texto: 'Garante que a coluna não terá valores repetidos', justificativa: 'Só o índice declarado como UNIQUE impõe essa restrição.' },
      ],
    },
    {
      assunto_idx: 3,
      enunciado: 'Em um relacionamento muitos-para-muitos entre ALUNO e DISCIPLINA, como o modelo relacional normalizado o representa?',
      fonte: null,
      correta: 1,
      alts: [
        { texto: 'Com uma tabela associativa contendo as chaves estrangeiras das duas entidades', justificativa: 'A tabela associativa (matrícula) resolve o N:N e ainda abriga atributos do relacionamento, como a data de inscrição.' },
        { texto: 'Com uma chave estrangeira de DISCIPLINA dentro de ALUNO', justificativa: 'Isso representaria no máximo uma disciplina por aluno (1:N).' },
        { texto: 'Com colunas repetidas disciplina1, disciplina2, disciplina3 em ALUNO', justificativa: 'Grupos repetitivos violam a primeira forma normal.' },
        { texto: 'Com uma visão materializada unindo as duas tabelas', justificativa: 'Visão é derivada de dados existentes; não é o modo de representar o relacionamento.' },
      ],
    },
    {
      assunto_idx: 3,
      enunciado: 'O que caracteriza a propriedade de Isolamento em uma transação ACID?',
      fonte: 'ENADE 2019',
      correta: 4,
      alts: [
        { texto: 'A transação é executada inteira ou não é executada', justificativa: 'Essa é a atomicidade.' },
        { texto: 'O banco permanece em estado válido segundo as restrições declaradas', justificativa: 'Essa é a consistência.' },
        { texto: 'Os efeitos confirmados sobrevivem a falhas de energia', justificativa: 'Essa é a durabilidade.' },
        { texto: 'Transações concorrentes não enxergam os estados intermediários umas das outras', justificativa: 'O isolamento define o quanto uma transação pode observar do trabalho ainda não confirmado de outra, com níveis como READ COMMITTED e SERIALIZABLE.' },
      ],
    },
    {
      assunto_idx: 3,
      enunciado: 'Qual cláusula SQL filtra o resultado de uma agregação depois do GROUP BY?',
      fonte: null,
      correta: 2,
      alts: [
        { texto: 'WHERE', justificativa: 'O WHERE filtra linhas antes do agrupamento e não aceita funções de agregação.' },
        { texto: 'HAVING', justificativa: 'O HAVING é aplicado sobre os grupos já formados, e por isso pode usar COUNT, SUM e afins.' },
        { texto: 'ORDER BY', justificativa: 'O ORDER BY ordena o resultado, não filtra.' },
        { texto: 'LIMIT', justificativa: 'O LIMIT corta a quantidade de linhas devolvidas, sem critério de conteúdo.' },
      ],
    },
    {
      assunto_idx: 3,
      enunciado:
        'Uma tabela PEDIDO guarda, além do número do pedido, o CPF, o nome e o endereço do cliente, repetidos em todo pedido do mesmo cliente. Aponte quais anomalias isso causa, diga qual forma normal está sendo violada e descreva a correção.',
      fonte: 'ENADE 2022 (adaptada)',
      resposta_esperada:
        'Espera-se: (1) anomalias de atualização (mudar o endereço exige alterar todas as linhas), de inserção (não dá para cadastrar cliente sem pedido) e de exclusão (apagar o último pedido perde o cliente), além de redundância; (2) violação da 3FN, por dependência transitiva de nome e endereço em relação ao CPF, que não é a chave da tabela; (3) correção: separar a tabela CLIENTE (CPF como chave, nome e endereço) e deixar em PEDIDO apenas a chave estrangeira do cliente. Resposta completa nomeia as anomalias e a 3FN.',
    },
  ]

  // idempotente: so cria a questao se ainda nao existir (mesmo assunto + enunciado).
  for (const q of questoesSeed) {
    const assuntoId = assuntos[q.assunto_idx].id
    const jaExiste = await prisma.questao.findFirst({
      where: { assunto_id: assuntoId, enunciado: q.enunciado },
      select: { id: true },
    })
    if (jaExiste) continue

    const ehDiscursiva = q.resposta_esperada != null
    await prisma.questao.create({
      data: {
        assunto_id: assuntoId,
        enunciado: q.enunciado,
        tipo: ehDiscursiva ? TipoQuestao.discursiva : TipoQuestao.multipla_escolha,
        fonte: q.fonte ?? null,
        resposta_esperada: ehDiscursiva ? q.resposta_esperada : null,
        alternativas: ehDiscursiva
          ? undefined
          : {
              create: (q.alts ?? []).map((a, i) => ({
                ordem: i + 1,
                texto: a.texto,
                correta: i + 1 === q.correta,
                justificativa: a.justificativa,
              })),
            },
      },
    })
  }

  // -------------------------------------------------------------------------
  // Turma povoada: ~45 alunos realistas, todos inscritos na turma "Preparatório ENADE"
  // (codigo de convite SIMUL1), onde moram as 3 provas de prazo vencido com estatistica real.
  //
  // DESVIO INTENCIONAL (mantido da versao anterior): as provas com estatistica NAO ficam na
  // turma seed 8KQ2ZP. Motivo: o servico de geracao de prova exclui, por padrao
  // (permitir_repetidas=false), questoes ja usadas em QUALQUER prova da MESMA turma. Se os
  // simulados (que usam boa parte do banco) morassem na 8KQ2ZP, esgotariam o pool da turma e
  // quebrariam os e2e de geracao de prova (provas.spec assume pool intacto na 8KQ2ZP).
  // Os 10 alunos originais seguem inscritos TAMBEM na 8KQ2ZP (compatibilidade com o que ja
  // existia); os 35 novos ficam so na turma de volume, pra 8KQ2ZP continuar enxuta nos testes.
  // A materia da turma de volume tem codigo TEC-350, DISTINTO de TEC-301, porque os e2e
  // localizam a turma seed por materia.codigo === "TEC-301".
  // -------------------------------------------------------------------------
  const materiaSimuladoExistente = await prisma.materia.findFirst({
    where: { codigo: 'TEC-350', curso_id: curso.id },
  })
  const materiaSimulado = materiaSimuladoExistente
    ? materiaSimuladoExistente.nome === 'Preparatório ENADE'
      ? materiaSimuladoExistente
      : await prisma.materia.update({
          where: { id: materiaSimuladoExistente.id },
          data: { nome: 'Preparatório ENADE' },
        })
    : await prisma.materia.create({
        data: { curso_id: curso.id, nome: 'Preparatório ENADE', codigo: 'TEC-350' },
      })

  // turma dedicada ao volume (pool proprio, nao interfere na turma seed dos testes).
  const turmaSimulado = await prisma.turma.upsert({
    where: { codigo_convite: 'SIMUL1' },
    update: {},
    create: {
      materia_id: materiaSimulado.id,
      professor_id: usuarioProfessor.id,
      codigo_convite: 'SIMUL1',
      periodo: '2026.2',
    },
  })

  // 45 alunos. Os 10 primeiros sao os originais (nao mudam de email nem de matricula).
  // `ambas: true` = inscrito tambem na turma seed 8KQ2ZP.
  const alunosSeed: { nome: string; email: string; matricula: string; noturno?: boolean; ambas?: boolean }[] = [
    { nome: 'Ana Beatriz Souza', email: 'ana.souza@uea.edu.br', matricula: '2318080010', ambas: true },
    { nome: 'Bruno Carvalho Lima', email: 'bruno.lima@uea.edu.br', matricula: '2318080011', ambas: true },
    { nome: 'Carla Mendes Rocha', email: 'carla.rocha@uea.edu.br', matricula: '2318080012', ambas: true },
    { nome: 'Diego Fernandes Alves', email: 'diego.alves@uea.edu.br', matricula: '2318080013', ambas: true },
    { nome: 'Eduarda Nogueira Pinto', email: 'eduarda.pinto@uea.edu.br', matricula: '2318080014', ambas: true },
    { nome: 'Felipe Ramos Barbosa', email: 'felipe.barbosa@uea.edu.br', matricula: '2318080015', noturno: true, ambas: true },
    { nome: 'Gabriela Torres Cunha', email: 'gabriela.cunha@uea.edu.br', matricula: '2318080016', noturno: true, ambas: true },
    { nome: 'Henrique Oliveira Dias', email: 'henrique.dias@uea.edu.br', matricula: '2318080017', noturno: true, ambas: true },
    { nome: 'Isabela Martins Freitas', email: 'isabela.freitas@uea.edu.br', matricula: '2318080018', noturno: true, ambas: true },
    { nome: 'Joao Pedro Almeida', email: 'joao.almeida@uea.edu.br', matricula: '2318080019', noturno: true, ambas: true },
    // volume R3 (11 a 45)
    { nome: 'Amanda Vasconcelos Nery', email: 'amanda.nery@uea.edu.br', matricula: '2318080020' },
    { nome: 'André Luiz Bittencourt', email: 'andre.bittencourt@uea.edu.br', matricula: '2318080021' },
    { nome: 'Beatriz Sampaio Moura', email: 'beatriz.moura@uea.edu.br', matricula: '2318080022' },
    { nome: 'Caio Henrique Peixoto', email: 'caio.peixoto@uea.edu.br', matricula: '2318080023' },
    { nome: 'Camila Andrade Vieira', email: 'camila.vieira@uea.edu.br', matricula: '2318080024' },
    { nome: 'Daniel Figueiredo Sales', email: 'daniel.sales@uea.edu.br', matricula: '2318080025' },
    { nome: 'Débora Cristina Maciel', email: 'debora.maciel@uea.edu.br', matricula: '2318080026' },
    { nome: 'Emanuel Castro Bezerra', email: 'emanuel.bezerra@uea.edu.br', matricula: '2318080027' },
    { nome: 'Fernanda Queiroz Lopes', email: 'fernanda.lopes@uea.edu.br', matricula: '2318080028' },
    { nome: 'Gustavo Rebelo Tavares', email: 'gustavo.tavares@uea.edu.br', matricula: '2318080029' },
    { nome: 'Helena Marques Batista', email: 'helena.batista@uea.edu.br', matricula: '2318080030', noturno: true },
    { nome: 'Igor Nascimento Farias', email: 'igor.farias@uea.edu.br', matricula: '2318080031', noturno: true },
    { nome: 'Jéssica Prado Coelho', email: 'jessica.coelho@uea.edu.br', matricula: '2318080032', noturno: true },
    { nome: 'Kauê Moraes Siqueira', email: 'kaue.siqueira@uea.edu.br', matricula: '2318080033', noturno: true },
    { nome: 'Larissa Amaral Pontes', email: 'larissa.pontes@uea.edu.br', matricula: '2318080034', noturno: true },
    { nome: 'Lucas Medeiros Brandão', email: 'lucas.brandao@uea.edu.br', matricula: '2318080035', noturno: true },
    { nome: 'Mariana Teixeira Duarte', email: 'mariana.duarte@uea.edu.br', matricula: '2318080036', noturno: true },
    { nome: 'Matheus Aragão Vilela', email: 'matheus.vilela@uea.edu.br', matricula: '2318080037', noturno: true },
    { nome: 'Nathália Ferreira Gomes', email: 'nathalia.gomes@uea.edu.br', matricula: '2318080038' },
    { nome: 'Otávio Bandeira Cordeiro', email: 'otavio.cordeiro@uea.edu.br', matricula: '2318080039' },
    { nome: 'Patrícia Lemos Andrade', email: 'patricia.andrade@uea.edu.br', matricula: '2318080040' },
    { nome: 'Paulo Sérgio Monteiro', email: 'paulo.monteiro@uea.edu.br', matricula: '2318080041' },
    { nome: 'Rafaela Guimarães Pires', email: 'rafaela.pires@uea.edu.br', matricula: '2318080042' },
    { nome: 'Renan Albuquerque Sá', email: 'renan.sa@uea.edu.br', matricula: '2318080043' },
    { nome: 'Rodrigo Vilanova Chaves', email: 'rodrigo.chaves@uea.edu.br', matricula: '2318080044' },
    { nome: 'Sabrina Cavalcante Rios', email: 'sabrina.rios@uea.edu.br', matricula: '2318080045', noturno: true },
    { nome: 'Samuel Antunes Padilha', email: 'samuel.padilha@uea.edu.br', matricula: '2318080046', noturno: true },
    { nome: 'Tatiane Barroso Correia', email: 'tatiane.correia@uea.edu.br', matricula: '2318080047', noturno: true },
    { nome: 'Thiago Pimentel Rezende', email: 'thiago.rezende@uea.edu.br', matricula: '2318080048', noturno: true },
    { nome: 'Vanessa Coutinho Salles', email: 'vanessa.salles@uea.edu.br', matricula: '2318080049', noturno: true },
    { nome: 'Victor Hugo Menezes', email: 'victor.menezes@uea.edu.br', matricula: '2318080050', noturno: true },
    { nome: 'Vinícius Drummond Paiva', email: 'vinicius.paiva@uea.edu.br', matricula: '2318080051', noturno: true },
    { nome: 'Wesley Fontenele Ribas', email: 'wesley.ribas@uea.edu.br', matricula: '2318080052' },
    { nome: 'Yasmin Carvalho Serra', email: 'yasmin.serra@uea.edu.br', matricula: '2318080053' },
    { nome: 'Yuri Santana Delgado', email: 'yuri.delgado@uea.edu.br', matricula: '2318080054' },
  ]

  const alunosCriados: { id: number; nome: string }[] = []
  for (const a of alunosSeed) {
    const u = await prisma.usuario.upsert({
      where: { email: a.email },
      update: {},
      create: {
        nome: a.nome,
        email: a.email,
        senha_hash: senhaHash,
        tipo: TipoUsuario.aluno,
      },
    })
    await prisma.aluno.upsert({
      where: { usuario_id: u.id },
      update: {},
      create: {
        usuario_id: u.id,
        matricula: a.matricula,
        curso_oferta_id: a.noturno ? ofertaNoturno.id : ofertaMatutino.id,
      },
    })
    if (a.ambas) {
      await prisma.inscricao.upsert({
        where: { aluno_id_turma_id: { aluno_id: u.id, turma_id: turma.id } },
        update: {},
        create: { aluno_id: u.id, turma_id: turma.id, status: StatusInscricao.ativa },
      })
    }
    await prisma.inscricao.upsert({
      where: { aluno_id_turma_id: { aluno_id: u.id, turma_id: turmaSimulado.id } },
      update: {},
      create: { aluno_id: u.id, turma_id: turmaSimulado.id, status: StatusInscricao.ativa },
    })
    alunosCriados.push({ id: u.id, nome: a.nome })
  }

  // -------------------------------------------------------------------------
  // PROVAS DA TURMA DE VOLUME · 3 provas, todas com prazo VENCIDO (estatistica liberada).
  //   P1  · 10 questoes objetivas (as originais do seed) · 42 dos 45 fizeram
  //   P2  · 20 questoes objetivas · 40 dos 45 fizeram
  //   P3  · mista: 4 objetivas + as 4 discursivas · 41 dos 45 fizeram, discursivas JA corrigidas
  // permitir_repetidas = true: as tres compartilham o mesmo banco de propósito.
  // -------------------------------------------------------------------------
  type QuestaoBanco = Prisma.QuestaoGetPayload<{ include: { alternativas: true } }>

  const questoesBanco = (await prisma.questao.findMany({
    where: { assunto: { curso_id: curso.id } },
    orderBy: { id: 'asc' },
    include: { alternativas: { orderBy: { ordem: 'asc' } } },
  })) as QuestaoBanco[]

  // As provas sao montadas a partir da DECLARACAO do seed (por enunciado), nunca de "tudo o que
  // existe no banco": questao deixada para tras por um e2e nao pode entrar numa prova do seed e
  // mudar a composicao dela de uma maquina para outra.
  const porEnunciado = new Map(questoesBanco.map((q) => [q.enunciado, q]))
  const doSeed = (filtro: (q: QuestaoSeed) => boolean): QuestaoBanco[] =>
    questoesSeed
      .filter(filtro)
      .map((q) => porEnunciado.get(q.enunciado))
      .filter((q): q is QuestaoBanco => q !== undefined)

  const objetivas = doSeed((q) => q.resposta_esperada == null)
  const discursivas = doSeed((q) => q.resposta_esperada != null)

  // as 10 originais, na ordem em que foram declaradas acima (P1 histórica).
  const questoesP1 = questoesSeed
    .slice(0, 10)
    .map((q) => porEnunciado.get(q.enunciado))
    .filter((q): q is QuestaoBanco => q !== undefined)

  // Cria a prova (idempotente por turma + titulo) com as questoes dadas, na ordem recebida.
  async function garantirProva(
    titulo: string,
    prazo: Date,
    duracaoMin: number,
    questoes: QuestaoBanco[],
  ) {
    const existente = await prisma.prova.findFirst({
      where: { turma_id: turmaSimulado.id, titulo },
    })
    if (existente) return existente

    const prova = await prisma.prova.create({
      data: {
        turma_id: turmaSimulado.id,
        titulo,
        prazo,
        duracao_min: duracaoMin,
        total_questoes: questoes.length,
        permitir_repetidas: true,
        status: StatusProva.publicada,
      },
    })

    // prova_assunto: quantidade por assunto = quantas questoes daquele assunto entraram.
    const porAssunto = new Map<number, number>()
    for (const q of questoes) porAssunto.set(q.assunto_id, (porAssunto.get(q.assunto_id) ?? 0) + 1)
    for (const [assuntoId, quantidade] of Array.from(porAssunto.entries())) {
      await prisma.provaAssunto.create({
        data: { prova_id: prova.id, assunto_id: assuntoId, quantidade },
      })
    }
    for (let i = 0; i < questoes.length; i++) {
      await prisma.provaQuestao.create({
        data: { prova_id: prova.id, questao_id: questoes[i].id, ordem: i + 1 },
      })
    }
    return prova
  }

  // Distribuicao deterministica de desempenho: cada aluno tem uma "taxa" espalhada entre 25% e
  // 94%, e o acerto de cada questao e funcao dos indices (aluno, questao). Isso da um mapa de
  // erro variado por assunto e por questao, em vez de "acerta as primeiras N".
  const taxaDoAluno = (i: number) => 0.25 + ((i * 37) % 70) / 100
  const acerta = (i: number, j: number) => ((i * 31 + j * 17 + 7) % 100) < Math.round(taxaDoAluno(i) * 100)

  const RESPOSTAS_DISCURSIVA = [
    'A árvore degenera quando as chaves entram já ordenadas, porque todo nó fica com um filho só e a altura vira O(n). A AVL guarda o fator de balanceamento e faz rotação quando ele passa de 1, mantendo a altura em O(log n).',
    'Se os dados chegam em ordem crescente a BST vira praticamente uma lista e a busca fica linear. A AVL faz rotações para manter os dois lados equilibrados, então a busca continua logarítmica.',
    'Usei OCP: crio uma interface FormaDePagamento e uma classe por meio (cartão, boleto, Pix). O serviço depende da interface, então adicionar Pix novo é só criar outra classe.',
    'O UDP não retransmite nem espera confirmação, então o atraso é menor, que é o que importa em vídeo ao vivo. A aplicação precisa cuidar de buffer de jitter, numeração dos pacotes e do controle de taxa.',
    'A tabela repete nome e endereço em todo pedido, então atualizar endereço exige mexer em várias linhas e apagar o último pedido perde o cliente. Isso viola a 3FN, e a correção é criar a tabela CLIENTE e deixar só a chave estrangeira no pedido.',
    'Acho que o problema é a redundância dos dados do cliente. O certo seria separar em outra tabela.',
    'A resposta envolve rotações na árvore para manter o balanceamento, evitando que ela fique torta demais de um lado.',
    'Aplicaria o princípio aberto/fechado com uma abstração comum, assim novas formas de pagamento entram sem alterar o código já testado.',
  ]

  const COMENTARIOS = [
    'Resposta completa: identificou a causa, o mecanismo de correção e o impacto na complexidade.',
    'Boa argumentação, mas faltou citar explicitamente o impacto na complexidade.',
    'Identificou o conceito certo. Aprofunde o mecanismo na próxima.',
    'Resposta correta no essencial, porém curta demais para a pontuação máxima.',
    'Faltou nomear o princípio e explicar como as classes se relacionam.',
    'Resposta vaga: cita o tema, mas não desenvolve o raciocínio pedido.',
  ]

  // Cria as tentativas ENTREGUES da prova (idempotente por prova + aluno).
  // `quemNaoFez` = indices dos alunos que NAO fizeram a prova.
  // `semCorrecao` (R5) = indices dos alunos que fizeram mas cujas DISCURSIVAS ficam sem nota,
  // para a fila de correcao do seed nascer com trabalho real em vez de vazia. A nota desses
  // alunos fica NULL (aguardando o professor), como manda a regra do contrato v1.8.
  async function garantirTentativas(
    prova: { id: number; prazo: Date; duracao_min: number },
    questoes: QuestaoBanco[],
    quemNaoFez: Set<number>,
    corrigirDiscursivas: boolean,
    semCorrecao: Set<number> = new Set(),
  ) {
    const total = questoes.length
    if (total === 0) return

    for (let i = 0; i < alunosCriados.length; i++) {
      if (quemNaoFez.has(i)) continue
      const alunoAtual = alunosCriados[i]
      // R5 · este aluno entrega, mas as discursivas dele ficam pendentes de correcao.
      const corrigirDesteAluno = corrigirDiscursivas && !semCorrecao.has(i)

      const jaTem = await prisma.tentativa.findUnique({
        where: { prova_id_aluno_id: { prova_id: prova.id, aluno_id: alunoAtual.id } },
      })
      if (jaTem) {
        // R5 · convergencia: num banco ja semeado antes, a tentativa deste aluno pode ter
        // vindo com as discursivas corrigidas. Idempotente significa "converge para o estado
        // declarado", nao "nunca toca": limpa a correcao para a fila aparecer sem precisar
        // recriar o banco do zero. Quem nao esta em `semCorrecao` segue intocado.
        if (semCorrecao.has(i)) {
          const idsDiscursivas = questoes
            .filter((q) => q.tipo === TipoQuestao.discursiva)
            .map((q) => q.id)
          if (idsDiscursivas.length > 0) {
            const limpas = await prisma.resposta.updateMany({
              where: {
                tentativa_id: jaTem.id,
                questao_id: { in: idsDiscursivas },
                nota_manual: { not: null },
              },
              data: { nota_manual: null, comentario_professor: null, corrigida_em: null },
            })
            if (limpas.count > 0) {
              await prisma.tentativa.update({ where: { id: jaTem.id }, data: { nota: null } })
            }
          }
        }
        continue // idempotente: nao regrava a tentativa
      }

      const tentativa = await prisma.tentativa.create({
        data: {
          prova_id: prova.id,
          aluno_id: alunoAtual.id,
          iniciada_em: new Date(prova.prazo.getTime() - prova.duracao_min * 60 * 1000),
          entregue_em: prova.prazo,
          status: StatusTentativa.entregue,
          nota: 0, // recalculada abaixo
        },
      })

      let somaPontos = 0
      for (let j = 0; j < questoes.length; j++) {
        const q = questoes[j]

        if (q.tipo === TipoQuestao.discursiva) {
          const texto = RESPOSTAS_DISCURSIVA[(i + j) % RESPOSTAS_DISCURSIVA.length]
          // nota espalhada entre 30 e 100, deterministica, correlacionada com a taxa do aluno.
          const notaManual = corrigirDesteAluno
            ? Math.min(100, 30 + Math.round(taxaDoAluno(i) * 60) + ((i + j) % 4) * 3)
            : null
          await prisma.resposta.create({
            data: {
              tentativa_id: tentativa.id,
              questao_id: q.id,
              texto,
              nota_manual: notaManual != null ? new Prisma.Decimal(notaManual.toFixed(2)) : null,
              comentario_professor: notaManual != null ? COMENTARIOS[(i + j) % COMENTARIOS.length] : null,
              corrigida_em: notaManual != null ? new Date(prova.prazo.getTime() + 1 * DIAS) : null,
            },
          })
          somaPontos += notaManual ?? 0
          continue
        }

        const correta = q.alternativas.find((alt) => alt.correta)!
        const erradas = q.alternativas.filter((alt) => !alt.correta)
        const acertou = acerta(i, j)
        const escolhida = acertou ? correta : erradas[(i + j) % erradas.length]
        if (acertou) somaPontos += 100
        await prisma.resposta.create({
          data: {
            tentativa_id: tentativa.id,
            questao_id: q.id,
            alternativa_id: escolhida.id,
          },
        })
      }

      // regra de nota do contrato v1.8: cada questao vale igual; nota = media das questoes.
      // Se alguma discursiva ficou sem correcao, a nota fica NULL (aguardando o professor).
      const temPendente = !corrigirDesteAluno && questoes.some((q) => q.tipo === TipoQuestao.discursiva)
      const nota = temPendente ? null : new Prisma.Decimal((somaPontos / total).toFixed(2))
      await prisma.tentativa.update({ where: { id: tentativa.id }, data: { nota } })
    }
  }

  // --- P1 · 10 objetivas originais, prazo 3 dias atras. 3 alunos nao fizeram.
  const p1 = await garantirProva('Simulado ENADE · P1', new Date(Date.now() - 3 * DIAS), 90, questoesP1)
  await garantirTentativas(p1, questoesP1, new Set([12, 27, 40]), true)

  // objetivas agrupadas por assunto, na ordem dos assuntos do seed: as provas de volume pegam
  // uma fatia de CADA assunto, para o dashboard "por assunto" ter as quatro barras.
  const objetivasPorAssunto = assuntos.map((a) => objetivas.filter((q) => q.assunto_id === a.id))

  // --- P2 · 20 objetivas (5 de cada assunto), prazo 7 dias atras. 5 nao fizeram.
  const questoesP2 = objetivasPorAssunto.flatMap((lista) => lista.slice(0, 5))
  const p2 = await garantirProva('Simulado ENADE · P2 · revisão geral', new Date(Date.now() - 7 * DIAS), 120, questoesP2)
  await garantirTentativas(p2, questoesP2, new Set([3, 14, 22, 33, 44]), true)

  // --- P3 · mista: 4 objetivas + as 4 discursivas, prazo 5 dias atras. 4 nao fizeram.
  //     Discursivas JA corrigidas, com notas e comentarios variados, EXCETO as de 3 alunos
  //     (R5): a fila de correcao do professor nasce com trabalho de verdade, para dar para
  //     testar o fluxo manual sem precisar montar uma prova nova a mao. Indices fixos (nao
  //     coincidem com quem nao fez), entao o seed segue deterministico e idempotente.
  const SEM_CORRECAO_P3 = new Set([1, 5, 12])
  const questoesP3 = [
    ...objetivasPorAssunto.map((lista) => lista[5]).filter((q): q is QuestaoBanco => q !== undefined),
    ...discursivas,
  ]
  const p3 = await garantirProva('Simulado ENADE · P3 · mista', new Date(Date.now() - 5 * DIAS), 60, questoesP3)
  await garantirTentativas(p3, questoesP3, new Set([7, 19, 31, 42]), true, SEM_CORRECAO_P3)

  // Contagens finais (conferencia rapida do volume gerado).
  const [qtdAlunos, qtdQuestoes, qtdDiscursivas, qtdInscritos, qtdTentativas, qtdPendentes] =
    await Promise.all([
      prisma.aluno.count(),
      prisma.questao.count(),
      prisma.questao.count({ where: { tipo: TipoQuestao.discursiva } }),
      prisma.inscricao.count({ where: { turma_id: turmaSimulado.id, status: StatusInscricao.ativa } }),
      prisma.tentativa.count({ where: { prova: { turma_id: turmaSimulado.id } } }),
      // R5 · respostas discursivas ainda sem nota (o tamanho da fila de correcao).
      prisma.resposta.count({
        where: {
          nota_manual: null,
          questao: { tipo: TipoQuestao.discursiva },
          tentativa: { prova: { turma_id: turmaSimulado.id } },
        },
      }),
    ])
  console.log('Seed concluido.')
  console.log(
    `alunos=${qtdAlunos} questoes=${qtdQuestoes} (discursivas=${qtdDiscursivas}) ` +
      `inscritos em "Preparatório ENADE"=${qtdInscritos} tentativas nas provas dela=${qtdTentativas} ` +
      `discursivas aguardando correcao=${qtdPendentes}`,
  )
}

main()
  .catch((e) => {
    console.error(e)
    process.exit(1)
  })
  .finally(async () => {
    await prisma.$disconnect()
  })
