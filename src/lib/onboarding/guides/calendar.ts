import { b, type Guide } from '../guideTypes';

export const CALENDAR_GUIDE: Guide = {
  id: 'calendar',
  group: 'app',
  icon: 'calendar',
  title: b('Calendar and planning', 'Calendario y planificación'),
  summary: b(
    'See your tasks and events by day, week or month, drag things to new times, invite colleagues, and let TTMS remind you to plan your day, your week and your month.',
    'Mira tus tareas y eventos por día, semana o mes, arrastra cosas a otras horas, invita a compañeros, y deja que TTMS te recuerde planificar tu día, tu semana y tu mes.',
  ),
  minutes: 15,
  tryHref: '/dashboard/calendar',
  tracks: 'all',
  sections: [
    {
      // Added 2026-11-25 with step 6 of the Planner. A new section id, so
      // nobody's progress on the guide is touched.
      id: 'planner-calendar',
      title: b('The new Planner: the Calendar tab', 'El nuevo Planner: la pestaña Calendario'),
      intro: b(
        'On the Planner, the Calendar is the same calendar, drawn lighter: one menu for what is shown, a tray of tasks to put on it, and the settings behind one button.',
        'En el Planner, el Calendario es el mismo calendario, más ligero: un menú para lo que se muestra, una bandeja de tareas para ponerle, y la configuración detrás de un botón.',
      ),
      screen: 'planner-calendar',
      steps: [
        { spot: 1, text: b('To schedule: every open task with no time yet, in your order. Drag one onto a day, or onto an hour in Week view, and it gets that day and time. No form, no separate work block.', 'Por agendar: cada tarea abierta sin hora, en tu orden. Arrástrala a un día, o a una hora en la vista Semana, y recibe ese día y esa hora. Sin formulario ni bloque de trabajo aparte.') },
        { spot: 2, text: b('Layers chooses what is drawn — your tasks, your events, holidays, and for admins and HR, birthdays and anniversaries. Your planning times are in the column on the right, where you can set or change them in a click. Settings holds how your reminders reach you and the plan you shared.', 'Capas elige qué se muestra — tus tareas, tus eventos, los feriados y, para administradores y RR. HH., cumpleaños y aniversarios. Tus horarios de planificación están en la columna de la derecha, donde los pones o cambias con un clic. Configuración tiene cómo te llegan los recordatorios y el plan que compartiste.') },
        { spot: 3, text: b('Month, Week, 4 days or Day. In the hour views, drag anything to another time and pull an event’s bottom edge to change how long it lasts.', 'Mes, Semana, 4 días o Día. En las vistas por hora, arrastra cualquier cosa a otra hora y jala el borde de abajo de un evento para cambiar cuánto dura.') },
        { spot: 4, text: b('Click a day to see everything on it. Click an item to open it in the side panel, the same one as on the Tasks tab.', 'Haz clic en un día para ver todo lo que tiene. Haz clic en algo para abrirlo en el panel lateral, el mismo de la pestaña Tareas.') },
      ],
    },
    {
      id: 'tour',
      title: b('The Calendar page', 'La página del Calendario'),
      intro: b('Your calendar shows the same tasks as My tasks, plus your events, holidays, and — for your eyes only — anything you shared.', 'Tu calendario muestra las mismas tareas de Mis tareas, más tus eventos, los feriados y — solo para ti — lo que compartiste.'),
      screen: 'calendar-month',
      steps: [
        { spot: 1, text: b('Today jumps back to today. The arrows go back and forward.', 'Hoy regresa al día de hoy. Las flechas van atrás y adelante.') },
        { spot: 2, text: b('Choose how much to see: Day, 4 days, Week or Month.', 'Elige cuánto ver: Día, 4 días, Semana o Mes.') },
        { spot: 3, text: b('My tasks and My events switch each layer on or off. Tasks are blue, events teal, until you give them a colour of your own.', 'Mis tareas y Mis eventos prenden o apagan cada capa. Las tareas son azules y los eventos verde azulado, hasta que les pongas tu propio color.') },
        { spot: 4, text: b('The small month jumps to any date.', 'El mes pequeño salta a cualquier fecha.') },
        { spot: 5, text: b('Click a day to see it, or the + on a day to add something on that day.', 'Haz clic en un día para verlo, o en el + de un día para agregar algo ese día.') },
        { spot: 6, text: b('Guatemalan public holidays are already on it, for everybody.', 'Los feriados de Guatemala ya están puestos, para todos.') },
      ],
    },
    {
      id: 'week',
      title: b('The week view: drag, stretch, double-click', 'La vista semanal: arrastrar, estirar, doble clic'),
      intro: b('On a computer, Week and Day are an hour grid, like Google Calendar.', 'En una computadora, Semana y Día son una cuadrícula por horas, como Google Calendar.'),
      screen: 'calendar-week',
      steps: [
        { spot: 1, text: b('Double-click an empty time to add an event there.', 'Haz doble clic en una hora vacía para agregar un evento ahí.') },
        { spot: 2, text: b('Drag a block to another time or another day.', 'Arrastra un bloque a otra hora o a otro día.') },
        { spot: 3, text: b('Pull the bottom edge of a block to make it longer or shorter.', 'Jala el borde de abajo de un bloque para hacerlo más largo o más corto.') },
        { spot: 4, text: b('Zoom in for taller hours and bigger names, or out to see the whole day at once.', 'Acerca para horas más altas y nombres más grandes, o aleja para ver todo el día.') },
        { spot: 5, text: b('All day: things with a date and no time.', 'Todo el día: cosas con fecha y sin hora.') },
      ],
      callouts: [
        { tone: 'tip', text: b('When you drag, stretch or edit one date of a repeating event, TTMS asks which to change: this event, this and following events, or all events. Choose "This event" for a one-off change. A repeating task asks too: just this one, or this and the ones after it.', 'Cuando arrastras, estiras o editas una fecha de un evento que se repite, TTMS pregunta cuál cambiar: este evento, este y los siguientes, o todos los eventos. Elige "Este evento" para un cambio de una vez. Una tarea que se repite también pregunta: solo esta, o esta y las siguientes.') },
        { tone: 'tip', text: b('On a phone, the week is a list by day instead of a grid.', 'En el teléfono, la semana es una lista por día en lugar de una cuadrícula.') },
        { tone: 'why', text: b('All times are office time — Guatemala. A client in Chicago saying "3pm" may mean a different hour for you; check before you write it down.', 'Todas las horas son hora de la oficina — Guatemala. Un cliente en Chicago que dice "3pm" puede querer decir otra hora para ti; revisa antes de anotarla.') },
      ],
    },
    {
      id: 'events',
      title: b('Add an event', 'Agregar un evento'),
      steps: [
        { text: b('Double-click a time, or press + on a day, and choose Event.', 'Haz doble clic en una hora, o presiona + en un día, y elige Evento.') },
        { text: b('Pick what sort of event: Call, Online meeting, In-person meeting, Focus time, Planning, Training, Break, Company activity or Other. It is a label to help you see your week.', 'Elige qué tipo de evento: Llamada, Reunión en línea, Reunión en persona, Tiempo de enfoque, Planificación, Capacitación, Descanso, Actividad de la empresa u Otro. Es una etiqueta para ayudarte a ver tu semana.') },
        { text: b('Set the start and end, and a reminder.', 'Pon el inicio y el final, y un recordatorio.') },
        { text: b('To invite colleagues: add them in With, then switch on "Invite them — put it on their calendars".', 'Para invitar compañeros: agrégalos en Con, y activa "Invitarlos — ponerlo en sus calendarios".') },
      ],
      callouts: [
        { tone: 'why', text: b('Invited colleagues can Accept or Decline. When you move, change or delete the event, their calendars follow and they get a chat message. They can choose their own colour and reminders, but not change the event.', 'Los compañeros invitados pueden Aceptar o Rechazar. Cuando mueves, cambias o borras el evento, sus calendarios lo siguen y reciben un mensaje en el chat. Pueden elegir su color y recordatorios, pero no cambiar el evento.') },
        { tone: 'warn', text: b('A "Company activity" is only on your own calendar. To tell everybody about something, post it in the Everyone room.', 'Una "Actividad de la empresa" solo está en tu calendario. Para avisarle a todos algo, publícalo en la sala Todos.') },
      ],
    },
    {
      id: 'planning',
      title: b('Planning prompts: the habit TTMS builds for you', 'Avisos de planificación: el hábito que TTMS crea por ti'),
      intro: b('TTMS asks you to set a time for four kinds of planning. Pick a time once, and it adds the planning to your calendar with a reminder.', 'TTMS te pide poner una hora para cuatro tipos de planificación. Elige una hora una vez, y la agrega a tu calendario con un recordatorio.'),
      screen: 'planning-prompt',
      steps: [
        { spot: 1, text: b('Morning review: a quick look over today’s plan. If you planned last night, it takes five minutes. Not asked after 1pm.', 'Revisión de la mañana: un vistazo rápido al plan de hoy. Si planificaste anoche, toma cinco minutos. No se pregunta después de la 1pm.') },
        { spot: 1, text: b('End of day: plan tomorrow before you leave.', 'Final del día: planifica mañana antes de irte.') },
        { spot: 1, text: b('Weekly, on Friday afternoon: plan next week. Monthly, on the last Friday: plan next month.', 'Semanal, el viernes en la tarde: planifica la siguiente semana. Mensual, el último viernes: planifica el siguiente mes.') },
        { spot: 2, text: b('Pick the start time and how long. "Your day" beside it shows your shift and what you already have, so you pick a free slot.', 'Elige la hora de inicio y cuánto dura. "Tu día" a un lado muestra tu turno y lo que ya tienes, para que escojas un espacio libre.') },
        { spot: 3, text: b('Tick "Repeat every weekday at this time" if you always plan at the same time. Leave it off if your days change — you will be asked again the next working day.', 'Marca "Repetir cada día laboral a esta hora" si siempre planificas a la misma hora. Déjalo sin marcar si tus días cambian — te preguntará otra vez el siguiente día laboral.') },
        { spot: 4, text: b('Already have a planning slot? Use one you have points TTMS at it instead of adding another.', '¿Ya tienes un espacio de planificación? Usar uno que tienes le dice a TTMS que use ese en lugar de agregar otro.') },
        { spot: 5, text: b('Not now asks again tomorrow. Don’t ask again stops it until you switch it back on in Planning time on the Calendar.', 'Ahora no pregunta otra vez mañana. No preguntar más lo detiene hasta que lo vuelvas a activar en Tiempo de planificación en el Calendario.') },
      ],
      callouts: [
        { tone: 'tip', text: b('Planning time on the Calendar page lists all four with their times. Change or set any of them there.', 'Tiempo de planificación en la página del Calendario muestra los cuatro con sus horas. Cambia o pon cualquiera ahí.') },
      ],
    },
    {
      // Added 2026-11-24 with step 2 of the Planner. A new section id, so
      // nobody's progress on the guide is touched.
      id: 'planner-popup',
      title: b('On the new Planner: the planning pop-up', 'En el nuevo Planner: la ventana de planificación'),
      intro: b(
        'If Planner is in your menu, the card above is replaced by a pop-up that is the plan itself. It opens on your first page of the working day with three things already picked, from your own list and from what is waiting on you in TTMS. Planning takes about a minute.',
        'Si en tu menú aparece Planner, la tarjeta de arriba se reemplaza por una ventana que es el plan mismo. Se abre en tu primera página del día laboral con tres cosas ya elegidas, de tu propia lista y de lo que te espera en TTMS. Planear toma como un minuto.',
      ),
      screen: 'planner-popup',
      steps: [
        { spot: 1, text: b('Suggested 3: the most pressing of what it found. Use these 3 accepts them as they are.', 'Las 3 sugeridas: lo más urgente de lo que encontró. Usar estas 3 las acepta tal cual.') },
        // Rewritten 2026-12-01: the first screen is shorter, the rest is behind Show more.
        { spot: 2, text: b('Or pick your own: this week’s priorities, tasks already on today, and anything late or due. Show more opens the rest: what is waiting on you by your role (reviews and BOLs for dispatch, signed copies to verify, invoices and payments for finance, time off and corrections for HR, approvals for admins, your next onboarding steps in your first 90 days), what TTMS found in your loads (a load picking up or delivering today, an SA not signed, a POD missing, a quote with no answer), clients with no load in three months, and tasks coming up. Something else? Type it at the bottom.', 'O elige las tuyas: las prioridades de esta semana, tareas que ya están en hoy y lo atrasado o por vencer. Mostrar más abre lo demás: lo que te espera según tu rol (revisiones y BOL para despacho, copias firmadas por verificar, facturas y pagos para finanzas, tiempo libre y correcciones para RR. HH., aprobaciones para administradores, tus próximos pasos de inducción en tus primeros 90 días), lo que TTMS encontró en tus cargas (una carga que recoge o entrega hoy, un SA sin firmar, un POD que falta, una cotización sin respuesta), clientes sin carga en tres meses y tareas próximas. ¿Algo más? Escríbelo abajo.') },
        { spot: 3, text: b('Plan these gives each one a time between your meetings, Today’s 3 first: half an hour unless you change how long, as soon as possible or, if you keep mornings for calls, in the afternoon. Plan my whole day asks a few questions first, written for your role, to catch what is not on your list. The last step shows your manager’s copy: Share my plan, or Keep it to myself.', 'Planear estas le da a cada una una hora entre tus reuniones, primero tus 3 de hoy: media hora a menos que cambies cuánto dura, lo antes posible o, si guardas las mañanas para llamadas, en la tarde. Planear todo mi día hace unas preguntas primero, pensadas para tu rol, para encontrar lo que no está en tu lista. El último paso muestra la copia de tu jefe: Compartir mi plan, o Guardármelo.') },
        { spot: 4, text: b('You can put it off twice: 15 minutes, then 5. The third time, plan just one thing to get back to work. I’m off today closes it if you are not working.', 'Puedes posponerla dos veces: 15 minutos y luego 5. La tercera vez, planea solo una cosa para volver al trabajo. Hoy no trabajo la cierra si no estás trabajando.') },
        { spot: 5, text: b('While it is put off, an orange bar with a countdown stays at the top of every page. Plan now opens it.', 'Mientras está pospuesta, una barra naranja con cuenta regresiva queda arriba de cada página. Planear ahora la abre.') },
      ],
      callouts: [
        // Added 2026-12-01.
        { tone: 'tip', text: b('At the top, What is Today’s 3 says what the three are for in your role, and a line says how your last working day went: how many of its tasks got done. If you have finished well under what you planned three days running, it says so and suggests a shorter list. A list you finish beats a long one you carry.', 'Arriba, Qué son tus 3 de hoy dice para qué son las tres en tu rol, y una línea dice cómo te fue el último día laboral: cuántas de sus tareas quedaron hechas. Si tres días seguidos terminaste bastante menos de lo que planeaste, te lo dice y sugiere una lista más corta. Una lista que terminas vale más que una larga que arrastras.') },
        // Added 2026-11-30: more than three, the full editor, closing old tasks.
        { tone: 'tip', text: b('More than three? Keep tapping. The first three are Today’s 3; anything after them is marked Also today and gets its own half hour too. Add a task with details and Add a meeting or event open the full editor — steps, deadline, reminders, repeats, the load, people — and the pencil on any task opens it the same way. A task left open on an earlier day can be marked Done or Not done right in the list, on its own day, without planning it; Undo opens it again.', '¿Más de tres? Sigue tocando. Las primeras tres son tus 3 de hoy; las que siguen se marcan También hoy y también reciben su media hora. Agregar una tarea con detalles y Agregar una reunión o evento abren el editor completo — pasos, fecha límite, recordatorios, repeticiones, la carga, personas — y el lápiz de cualquier tarea la abre igual. Una tarea que quedó abierta un día anterior se puede marcar Hecha o No hecha ahí mismo en la lista, en su propio día, sin planearla; Deshacer la vuelve a abrir.') },
        { tone: 'tip', text: b('Each task says where it already is. One booked today keeps its time. One left open on an earlier day can be rescheduled to today (it stays on its old day marked Rescheduled, and today’s copy keeps its steps and how far they got) or copied, with or without its steps. One planned for later can be moved to today or copied; Coming up, under Show more, lists the next two weeks. The way it will be planned is written under it once picked; Change offers the others. Typing the name of a task you already have offers that one first.', 'Cada tarea dice dónde está. Una reservada para hoy conserva su hora. Una que quedó abierta un día anterior se puede reprogramar para hoy (queda en su día marcada como Reprogramada, y la copia de hoy conserva sus pasos y lo que avanzaste) o copiar, con o sin sus pasos. Una planeada para más adelante se puede mover a hoy o copiar; Próximas, en Mostrar más, muestra las siguientes dos semanas. Al elegirla, debajo dice cómo se va a planear; Cambiar ofrece las otras formas. Si escribes el nombre de una tarea que ya tienes, te ofrece esa primero.') },
        { tone: 'tip', text: b('One for each day: tasks like Review my plan for today or Plan for tomorrow belong to their own day. A copy left open on an earlier day is marked Done or Not done right there, never moved onto today. If today has none, Add one for today puts one on your calendar.', 'Una para cada día: tareas como Revisar mi plan de hoy o Planear mañana pertenecen a su propio día. Una copia que quedó abierta un día anterior se marca ahí mismo como Hecha o No hecha, nunca se mueve a hoy. Si hoy no tiene una, Agregar una para hoy pone una en tu calendario.') },
        { tone: 'tip', text: b('A quarter hour before your shift ends, the same pop-up closes the day: mark each task Done or Not done, or move it to tomorrow (it stays on today marked Rescheduled, and tomorrow’s copy keeps its steps), and see your day’s receipt. On Fridays it offers to plan next week, and on the month’s last Friday next month too.', 'Un cuarto de hora antes de que termine tu turno, la misma ventana cierra el día: marca cada tarea como Hecha o No hecha, o muévela a mañana (queda en hoy marcada como Reprogramada, y la copia de mañana conserva sus pasos), y mira el resumen de tu día. Los viernes ofrece planear la próxima semana, y el último viernes del mes también el próximo mes.') },
        { tone: 'why', text: b('Not planned by 10:00? A line in Your reminders in chat has a Plan my day button. Days off on your schedule, holidays and time off you asked for never ask at all.', '¿No has planeado a las 10:00? Una línea en Tus recordatorios en el chat tiene un botón Planear mi día. Los días libres de tu horario, los feriados y el tiempo libre que pediste nunca preguntan.') },
      ],
    },
    {
      // Added 2026-12-01 (board cards #152, #153). A new section id.
      id: 'planner-week',
      title: b('Planning your week and your month', 'Planear tu semana y tu mes'),
      intro: b(
        'A day planned with no week behind it fills up with whatever rings first. On the Planner, Plan my week and Plan my month take you through a short plan: three priorities for the week or the month, which every morning’s plan then offers you.',
        'Un día planeado sin una semana detrás se llena con lo primero que suena. En el Planner, Planear mi semana y Planear mi mes te llevan por un plan corto: tres prioridades para la semana o el mes, que luego el plan de cada mañana te ofrece.',
      ),
      steps: [
        { text: b('Open it from This week’s priorities on the Today tab, from the line in the morning pop-up when the week has none, or from Plan next week when you close the day on a Friday (and Plan next month on the last Friday).', 'Ábrelo desde Prioridades de esta semana en la pestaña Hoy, desde la línea de la ventana de la mañana cuando la semana no tiene, o desde Planear la próxima semana al cerrar el día un viernes (y Planear el próximo mes el último viernes).') },
        { text: b('Pick the week or month: this one, the next, or any other. From Thursday it starts on next week; in a month’s last week, on next month.', 'Elige la semana o el mes: este, el próximo u otro. Desde el jueves empieza en la próxima semana; en la última semana del mes, en el próximo mes.') },
        { text: b('Look back: tick which of last time’s priorities got done, see how many tasks were finished, not done, moved on or still open, and, if you like, say what went well and what got in the way.', 'Mira atrás: marca cuáles de las prioridades anteriores quedaron hechas, mira cuántas tareas se terminaron, no se hicieron, se movieron o siguen abiertas y, si quieres, di qué salió bien y qué te lo impidió.') },
        { text: b('Look ahead: the meetings and deadlines already in that week or month.', 'Mira adelante: las reuniones y fechas límite que ya hay en esa semana o mes.') },
        { text: b('Name up to three priorities, as outcomes: “Win two new reefer clients”, not “Make calls”. Last time’s unfinished ones, and for a week the month’s, are one tap away.', 'Escribe hasta tres prioridades, como resultados: “Ganar dos clientes nuevos de refrigerado”, no “Hacer llamadas”. Las que quedaron sin terminar y, para una semana, las del mes, están a un toque.') },
        { text: b('For a week, block time: a day and a length for each priority. It goes on that day’s first free time as an ordinary task you can move.', 'Para una semana, reserva tiempo: un día y una duración para cada prioridad. Va en la primera hora libre de ese día como una tarea normal que puedes mover.') },
      ],
      callouts: [
        { tone: 'tip', text: b('Every morning, the planning pop-up puts one of the week’s open priorities in its suggested 3, and lists the others under This week’s priorities.', 'Cada mañana, la ventana de planificación pone una de las prioridades abiertas de la semana en sus 3 sugeridas, y muestra las demás en Prioridades de esta semana.') },
        { tone: 'tip', text: b('Finishing the plan ticks your Plan next week or Plan next month task Done, if you have one on the calendar.', 'Terminar el plan marca como Hecha tu tarea Planear la próxima semana o Planear el próximo mes, si tienes una en el calendario.') },
        { tone: 'why', text: b('Your priorities and your answers are private. They are not part of the day plan you share, and no manager screen shows them.', 'Tus prioridades y tus respuestas son privadas. No son parte del plan del día que compartes, y ninguna pantalla de gerentes las muestra.') },
      ],
    },
    {
      id: 'share',
      title: b('Sharing your day plan', 'Compartir tu plan del día'),
      points: [
        b('When you tick your morning review Done, TTMS shares that day’s plan. When you tick end-of-day planning Done, it shares the next working day’s. A notice tells you each time.', 'Cuando marcas tu revisión de la mañana como Hecha, TTMS comparte el plan de ese día. Cuando marcas la planificación del final del día como Hecha, comparte el del siguiente día laboral. Un aviso te lo dice cada vez.'),
        b('What is shared is a copy: the titles and times of your tasks and events. Never whether you finished them.', 'Lo que se comparte es una copia: los títulos y horas de tus tareas y eventos. Nunca si los terminaste.'),
        b('Your team lead (and admins) see it on Team plans. You see exactly what was shared in My shared plan.', 'Tu líder de equipo (y los administradores) lo ven en Planes del equipo. Tú ves exactamente lo que se compartió en Mi plan compartido.'),
        b('They also see how many of your working days each month you shared a plan. Keeping a plan to yourself counts as not shared.', 'También ven cuántos de tus días laborales de cada mes compartiste un plan. Guardarte un plan cuenta como no compartido.'),
        b('Mark any item Busy to share only that you are busy then, not what it is.', 'Marca cualquier elemento como Ocupado para compartir solo que estás ocupado, no qué es.'),
        b('Changed your plan after sharing? Share again — the copy does not follow your edits.', '¿Cambiaste tu plan después de compartir? Comparte otra vez — la copia no sigue tus cambios.'),
      ],
    },
    {
      id: 'team-plans',
      title: b('Team plans (team leads and admins)', 'Planes del equipo (líderes y administradores)'),
      points: [
        b('The Team plans tab shows what each person on your team shared for the day, in four ways: Agenda, Table, Timeline and Week.', 'La pestaña Planes del equipo muestra lo que cada persona de tu equipo compartió para el día, de cuatro formas: Agenda, Tabla, Línea de tiempo y Semana.'),
        b('Month shows, for each person, how many of their working days that month had a plan shared, as a percentage. Open a row to see which days were missed, and a day to see that day.', 'Mes muestra, por persona, cuántos de sus días laborales de ese mes tuvieron un plan compartido, como porcentaje. Abre una fila para ver qué días faltaron, y un día para ver ese día.'),
        b('It counts days shared, not days planned: somebody who keeps their plan to themselves reads as not shared. Ask before reading anything into a low number.', 'Cuenta días compartidos, no días planeados: quien se guarda su plan aparece como no compartido. Pregunta antes de sacar conclusiones de un número bajo.'),
        b('"Not shared yet" means that person has not ticked their planning Done today. A quick, kind message usually fixes it.', '"Aún no compartido" quiere decir que esa persona no ha marcado su planificación como Hecha hoy. Un mensaje rápido y amable suele resolverlo.'),
        b('Find a person, filter to one team, or show only people who shared.', 'Busca a una persona, filtra a un equipo, o muestra solo a quienes compartieron.'),
      ],
      callouts: [
        { tone: 'why', text: b('A plan is shared to help a team work together, not to score people. Use it to spot who is overloaded or free to help.', 'Un plan se comparte para ayudar al equipo a trabajar juntos, no para calificar a la gente. Úsalo para ver quién está sobrecargado o libre para ayudar.') },
      ],
    },
    {
      id: 'reminder-settings',
      title: b('How reminders reach you', 'Cómo te llegan los recordatorios'),
      points: [
        b('Beside the calendar, "Reminders for my tasks and events" sets how they are sent: Email (when an admin allows it) and A private chat message.', 'Junto al calendario, "Recordatorios de mis tareas y eventos" define cómo se envían: Correo (si un administrador lo permite) y Mensaje privado en el chat.'),
        b('With both off, none of your reminders are sent.', 'Con ambos apagados, no se envía ninguno de tus recordatorios.'),
      ],
    },
    {
      id: 'celebrations',
      title: b('Birthdays and anniversaries (admin and HR)', 'Cumpleaños y aniversarios (admin y RR. HH.)'),
      points: [
        b('Admin and HR see a layer with everyone’s birthdays and work anniversaries. Nobody else does.', 'Admin y RR. HH. ven una capa con los cumpleaños y aniversarios de todos. Nadie más.'),
        b('Click a name to set a one-off reminder. Standing reminders go out at 8am Guatemala time.', 'Haz clic en un nombre para poner un recordatorio de una vez. Los recordatorios fijos salen a las 8am hora de Guatemala.'),
        b('"Not announced" means that person asked not to be named in the Everyone room.', '"No anunciado" quiere decir que esa persona pidió no ser nombrada en la sala Todos.'),
      ],
    },
  ],
  faq: [
    { q: b('I moved an event and my colleague says it is still at the old time.', 'Moví un evento y mi compañero dice que sigue a la hora anterior.'),
      a: b('Ask them to reload the page. Their copy follows yours as soon as you save.', 'Pídele que recargue la página. Su copia sigue la tuya en cuanto guardas.') },
    { q: b('Where are my tasks from months ago?', '¿Dónde están mis tareas de hace meses?'),
      a: b('Go back to that month on the Calendar. Work older than 90 days moves to history and is shown there, read-only.', 'Ve a ese mes en el Calendario. El trabajo de más de 90 días pasa al historial y se muestra ahí, solo para leer.') },
    { q: b('Why does the planning card keep asking me?', '¿Por qué la tarjeta de planificación me sigue preguntando?'),
      a: b('You set a one-off time, which covers only that day. Tick the repeat box to be asked less.', 'Pusiste una hora de una vez, que cubre solo ese día. Marca la casilla de repetir para que pregunte menos.') },
  ],
  quiz: [
    { q: b('How do you add an event at 3pm Wednesday in the week view?', '¿Cómo agregas un evento el miércoles a las 3pm en la vista semanal?'),
      options: [b('Double-click 3pm on Wednesday', 'Doble clic en las 3pm del miércoles'), b('Email yourself', 'Enviarte un correo'), b('Ask an admin', 'Pedírselo a un administrador')],
      answer: 0, why: b('Double-click any empty time to add an event there.', 'Doble clic en cualquier hora vacía agrega un evento ahí.') },
    { q: b('What does your team lead see when you share your plan?', '¿Qué ve tu líder cuando compartes tu plan?'),
      options: [b('Everything on your list, live', 'Todo en tu lista, en vivo'), b('A copy of titles and times', 'Una copia de títulos y horas'), b('Which tasks you finished', 'Qué tareas terminaste')],
      answer: 1, why: b('It is a copy, never live, and never says what was done.', 'Es una copia, nunca en vivo, y nunca dice qué se hizo.') },
  ],
};
