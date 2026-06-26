const fastify = require('fastify')({ logger: true })
const { Pool } = require('pg')

const pool = new Pool({
  host: 'localhost',
  port: 5432,
  database: 'ecommerce',
  user: 'postgres',
  password: 'Gabriel-1904',
})

fastify.register(require('@fastify/cors'), { origin: '*' })

// RF03 - Catálogo de produtos de tecnologia
fastify.get('/api/produtos', async (req, reply) => {
  const result = await pool.query(`
    SELECT p.id, p.nome, p.descricao, p.preco, p.estoque, c.nome AS categoria
    FROM produtos p
    JOIN categorias c ON c.id = p.categoria_id
    WHERE p.ativo = true
    ORDER BY c.nome, p.nome
  `)
  return result.rows
})

// RF06 - Rastreamento de entrega (cliente vê status do pedido)
fastify.get('/api/pedidos/:clienteId', async (req, reply) => {
  const { clienteId } = req.params
  const result = await pool.query(`
    SELECT p.id, p.total, p.status AS status_pedido,
           e.status AS status_entrega, e.previsao_entrega
    FROM pedidos p
    LEFT JOIN entregas e ON e.pedido_id = p.id
    WHERE p.cliente_id = $1
    ORDER BY p.criado_em DESC
  `, [clienteId])
  return result.rows
})

// RF06 - Motorista atualiza status da entrega
fastify.patch('/api/entregas/:id/status', async (req, reply) => {
  const { id } = req.params
  const { status } = req.body
  const validos = ['aguardando', 'coletado', 'em_rota', 'entregue']
  if (!validos.includes(status)) {
    return reply.code(400).send({ error: 'Status inválido' })
  }
  const entregue_em = status === 'entregue' ? new Date() : null
  const result = await pool.query(
    'UPDATE entregas SET status = $1, entregue_em = $2 WHERE id = $3 RETURNING *',
    [status, entregue_em, id]
  )
  return result.rows[0]
})

// RF07 - Controle de estoque (reduz ao confirmar pedido)
fastify.patch('/api/pedidos/:id/confirmar', async (req, reply) => {
  const { id } = req.params

  const itens = await pool.query(
    'SELECT produto_id, quantidade FROM itens_pedido WHERE pedido_id = $1',
    [id]
  )

  for (const item of itens.rows) {
    const produto = await pool.query(
      'SELECT estoque FROM produtos WHERE id = $1',
      [item.produto_id]
    )
    if (produto.rows[0].estoque < item.quantidade) {
      return reply.code(400).send({ error: 'Estoque insuficiente para um dos produtos' })
    }
    await pool.query(
      'UPDATE produtos SET estoque = estoque - $1 WHERE id = $2',
      [item.quantidade, item.produto_id]
    )
  }

  await pool.query(
    "UPDATE pedidos SET status = 'confirmado', atualizado_em = NOW() WHERE id = $1",
    [id]
  )

  await pool.query(
    'INSERT INTO entregas (pedido_id, status) VALUES ($1, $2)',
    [id, 'aguardando']
  )

  return { message: 'Pedido confirmado e entrega criada' }
})

// RF09 - Motorista registra ocorrência na entrega
fastify.post('/api/entregas/:id/ocorrencias', async (req, reply) => {
  const { id } = req.params
  const { tipo, descricao } = req.body
  const tiposValidos = ['atraso', 'avaria', 'endereco_nao_localizado']

  if (!tiposValidos.includes(tipo)) {
    return reply.code(400).send({ error: 'Tipo de ocorrência inválido' })
  }

  const result = await pool.query(
    'INSERT INTO ocorrencias (entrega_id, tipo, descricao) VALUES ($1, $2, $3) RETURNING *',
    [id, tipo, descricao]
  )
  return reply.code(201).send(result.rows[0])
})

// RF09 - Listar ocorrências de uma entrega
fastify.get('/api/entregas/:id/ocorrencias', async (req, reply) => {
  const { id } = req.params
  const result = await pool.query(
    'SELECT * FROM ocorrencias WHERE entrega_id = $1 ORDER BY registrado_em DESC',
    [id]
  )
  return result.rows
})

fastify.listen({ port: 3000, host: '0.0.0.0' }, err => {
  if (err) { console.error(err); process.exit(1) }
})