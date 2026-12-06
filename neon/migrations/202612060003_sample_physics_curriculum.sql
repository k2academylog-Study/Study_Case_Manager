begin;

do $$
declare
  v_sub record;
  v_year_id uuid;
  v_class_id uuid;
  v_syllabus_id uuid;
  v_chapter_id uuid;
  v_topic_id uuid;
  v_item jsonb;
  v_ch jsonb;
  v_tp jsonb;
  v_st jsonb;
  v_curriculum jsonb := '[
    {
      "className": "Class 6",
      "chapters": [
        {
          "position": 1,
          "name": "Motion and Measurement of Distances",
          "topics": [
            {
              "name": "Standard Units of Measurement",
              "description": "Measuring length using SI units and avoiding parallax error.",
              "minutes": 45,
              "weight": 1,
              "subtopics": [
                { "name": "SI units and accurate scale reading", "minutes": 20 },
                { "name": "Rectilinear, circular, and periodic motion", "minutes": 25 }
              ]
            }
          ]
        },
        {
          "position": 2,
          "name": "Light, Shadows and Electricity",
          "topics": [
            {
              "name": "Shadows, Pinhole Camera and Circuits",
              "description": "Light propagation and simple closed electric circuits.",
              "minutes": 45,
              "weight": 1,
              "subtopics": [
                { "name": "Transparent, translucent, and opaque objects", "minutes": 20 },
                { "name": "Electric cell, bulb, and simple switch circuit", "minutes": 25 }
              ]
            }
          ]
        }
      ]
    },
    {
      "className": "Class 7",
      "chapters": [
        {
          "position": 1,
          "name": "Heat and Temperature",
          "topics": [
            {
              "name": "Measuring Temperature and Heat Transfer",
              "description": "Thermometers and modes of thermal energy transfer.",
              "minutes": 50,
              "weight": 1,
              "subtopics": [
                { "name": "Clinical and laboratory thermometers", "minutes": 20 },
                { "name": "Conduction, convection, and radiation", "minutes": 30 }
              ]
            }
          ]
        },
        {
          "position": 2,
          "name": "Motion and Time",
          "topics": [
            {
              "name": "Speed and Simple Pendulum",
              "description": "Measuring time intervals and plotting distance-time graphs.",
              "minutes": 45,
              "weight": 1,
              "subtopics": [
                { "name": "Speed formula and uniform motion", "minutes": 20 },
                { "name": "Time period of a simple pendulum and graphs", "minutes": 25 }
              ]
            }
          ]
        }
      ]
    },
    {
      "className": "Class 8",
      "chapters": [
        {
          "position": 1,
          "name": "Force and Pressure",
          "topics": [
            {
              "name": "Contact and Non-Contact Forces",
              "description": "Effects of force on state of motion and shape, and fluid pressure.",
              "minutes": 50,
              "weight": 1,
              "subtopics": [
                { "name": "Muscular, frictional, magnetic, and electrostatic forces", "minutes": 25 },
                { "name": "Pressure exerted by solids, liquids, and gases", "minutes": 25 }
              ]
            }
          ]
        },
        {
          "position": 2,
          "name": "Light and Sound",
          "topics": [
            {
              "name": "Laws of Reflection and Sound Vibrations",
              "description": "Reflection from plane mirrors and characteristics of sound.",
              "minutes": 45,
              "weight": 1,
              "subtopics": [
                { "name": "Regular vs. diffused reflection and multiple images", "minutes": 20 },
                { "name": "Amplitude, frequency, and pitch of sound", "minutes": 25 }
              ]
            }
          ]
        }
      ]
    },
    {
      "className": "Class 9",
      "chapters": [
        {
          "position": 1,
          "name": "Motion and Laws of Force",
          "topics": [
            {
              "name": "Distance, Displacement and Equations of Motion",
              "description": "Graphical and algebraic description of uniformly accelerated motion.",
              "minutes": 60,
              "weight": 2,
              "subtopics": [
                { "name": "Uniform vs. non-uniform motion and velocity-time graphs", "minutes": 25 },
                { "name": "Three equations of motion with numericals", "minutes": 35 }
              ]
            },
            {
              "name": "Newton Laws and Gravitation",
              "description": "Inertia, momentum, universal law of gravitation, and free fall.",
              "minutes": 50,
              "weight": 2,
              "subtopics": [
                { "name": "Inertia, F = ma, and conservation of momentum", "minutes": 25 },
                { "name": "Universal gravitation and acceleration due to gravity", "minutes": 25 }
              ]
            }
          ]
        },
        {
          "position": 2,
          "name": "Work, Energy and Sound",
          "topics": [
            {
              "name": "Mechanical Energy and Sound Waves",
              "description": "Work, kinetic/potential energy conservation, and wave propagation.",
              "minutes": 50,
              "weight": 1,
              "subtopics": [
                { "name": "Kinetic energy, potential energy, and conservation law", "minutes": 25 },
                { "name": "Longitudinal waves, echo, and reverberation", "minutes": 25 }
              ]
            }
          ]
        }
      ]
    },
    {
      "className": "Class 10",
      "chapters": [
        {
          "position": 1,
          "name": "Light — Reflection and Refraction",
          "topics": [
            {
              "name": "Spherical Mirrors and Ray Diagrams",
              "description": "Image formation in concave and convex mirrors and mirror formula.",
              "minutes": 60,
              "weight": 2,
              "subtopics": [
                { "name": "Ray diagrams for concave and convex mirrors", "minutes": 30 },
                { "name": "New Cartesian sign convention and mirror formula", "minutes": 30 }
              ]
            },
            {
              "name": "Refraction Through Lenses",
              "description": "Snell law, refractive index, lens formula, and power of a lens.",
              "minutes": 55,
              "weight": 2,
              "subtopics": [
                { "name": "Laws of refraction and refractive index", "minutes": 25 },
                { "name": "Lens formula, magnification, and power in dioptres", "minutes": 30 }
              ]
            }
          ]
        },
        {
          "position": 2,
          "name": "Electricity and Magnetic Effects",
          "topics": [
            {
              "name": "Ohm Law and Resistor Combinations",
              "description": "Electric potential, resistance factors, and series/parallel circuits.",
              "minutes": 60,
              "weight": 2,
              "subtopics": [
                { "name": "Ohm law, V-I characteristics, and resistivity", "minutes": 30 },
                { "name": "Equivalent resistance in series and parallel circuits", "minutes": 30 }
              ]
            },
            {
              "name": "Heating Effect and Electromagnetism",
              "description": "Joule heating, electric power, and magnetic field due to current.",
              "minutes": 50,
              "weight": 1,
              "subtopics": [
                { "name": "Joule law of heating and commercial unit of energy (kWh)", "minutes": 25 },
                { "name": "Right-hand thumb rule, solenoid, and Fleming left-hand rule", "minutes": 25 }
              ]
            }
          ]
        }
      ]
    },
    {
      "className": "Class 11",
      "chapters": [
        {
          "position": 1,
          "name": "Units and Measurements",
          "topics": [
            {
              "name": "SI Units and Dimensional Analysis",
              "description": "Fundamental units, dimensional formulas, and checking equation homogeneity.",
              "minutes": 50,
              "weight": 1,
              "subtopics": [
                { "name": "Fundamental and derived physical quantities", "minutes": 20 },
                { "name": "Dimensional equations and unit conversion", "minutes": 30 }
              ]
            },
            {
              "name": "Errors and Significant Figures",
              "description": "Measurement precision, error propagation, and rounding rules.",
              "minutes": 45,
              "weight": 1,
              "subtopics": [
                { "name": "Absolute, relative, and percentage errors", "minutes": 25 },
                { "name": "Rules for counting and rounding significant figures", "minutes": 20 }
              ]
            }
          ]
        },
        {
          "position": 2,
          "name": "Kinematics",
          "topics": [
            {
              "name": "Motion in a Straight Line",
              "description": "Instantaneous velocity, acceleration, graphs, and relative velocity.",
              "minutes": 60,
              "weight": 2,
              "subtopics": [
                { "name": "Position-time and velocity-time graph analysis", "minutes": 30 },
                { "name": "Calculus derivation of kinematic equations and free fall", "minutes": 30 }
              ]
            },
            {
              "name": "Vectors and Projectile Motion",
              "description": "Vector resolution, projectile trajectory, and uniform circular motion.",
              "minutes": 60,
              "weight": 2,
              "subtopics": [
                { "name": "Vector addition, dot product, and cross product", "minutes": 30 },
                { "name": "Time of flight, maximum height, and horizontal range", "minutes": 30 }
              ]
            }
          ]
        },
        {
          "position": 3,
          "name": "Laws of Motion",
          "topics": [
            {
              "name": "Newton Laws and Free-Body Diagrams",
              "description": "Equilibrium of concurrent forces, tension, and conservation of momentum.",
              "minutes": 60,
              "weight": 2,
              "subtopics": [
                { "name": "Free-body diagrams for blocks, pulleys, and inclined planes", "minutes": 35 },
                { "name": "Impulse and conservation of linear momentum", "minutes": 25 }
              ]
            },
            {
              "name": "Friction and Circular Dynamics",
              "description": "Static/kinetic friction and motion on level and banked circular roads.",
              "minutes": 50,
              "weight": 2,
              "subtopics": [
                { "name": "Angle of friction and angle of repose", "minutes": 25 },
                { "name": "Centripetal force and banking of curved tracks", "minutes": 25 }
              ]
            }
          ]
        },
        {
          "position": 4,
          "name": "Work, Energy and Power",
          "topics": [
            {
              "name": "Work-Energy Theorem and Collisions",
              "description": "Work by variable forces, potential energy curves, and elastic/inelastic collisions.",
              "minutes": 60,
              "weight": 2,
              "subtopics": [
                { "name": "Work done by spring force and conservative fields", "minutes": 30 },
                { "name": "Elastic and inelastic collisions in one dimension", "minutes": 30 }
              ]
            }
          ]
        }
      ]
    },
    {
      "className": "Class 12",
      "chapters": [
        {
          "position": 1,
          "name": "Electric Charges and Fields",
          "topics": [
            {
              "name": "Coulomb Law and Electric Field",
              "description": "Electrostatic force, superposition principle, electric field lines, and dipoles.",
              "minutes": 60,
              "weight": 2,
              "subtopics": [
                { "name": "Coulomb law in vector form and superposition principle", "minutes": 30 },
                { "name": "Electric dipole field on axial and equatorial lines", "minutes": 30 }
              ]
            },
            {
              "name": "Electric Flux and Gauss Law",
              "description": "Surface area vector, Gauss theorem, and symmetric charge distributions.",
              "minutes": 60,
              "weight": 2,
              "subtopics": [
                { "name": "Electric flux and statement of Gauss theorem", "minutes": 25 },
                { "name": "Field due to charged wire, plane sheet, and spherical shell", "minutes": 35 }
              ]
            }
          ]
        },
        {
          "position": 2,
          "name": "Current Electricity",
          "topics": [
            {
              "name": "Drift Velocity and Ohm Law",
              "description": "Microscopic origin of resistance, mobility, and temperature dependence.",
              "minutes": 50,
              "weight": 1,
              "subtopics": [
                { "name": "Drift velocity, relaxation time, and current density", "minutes": 25 },
                { "name": "EMF, internal resistance, and grouping of cells", "minutes": 25 }
              ]
            },
            {
              "name": "Kirchhoff Rules and Wheatstone Bridge",
              "description": "Multi-loop DC circuit analysis and balanced bridge conditions.",
              "minutes": 60,
              "weight": 2,
              "subtopics": [
                { "name": "Kirchhoff junction and loop rules with circuit numericals", "minutes": 35 },
                { "name": "Balanced Wheatstone bridge and meter bridge applications", "minutes": 25 }
              ]
            }
          ]
        },
        {
          "position": 3,
          "name": "Moving Charges and Magnetism",
          "topics": [
            {
              "name": "Biot-Savart Law and Ampere Circuital Law",
              "description": "Magnetic fields produced by steady currents and solenoids.",
              "minutes": 60,
              "weight": 2,
              "subtopics": [
                { "name": "Magnetic field on axis of circular current loop", "minutes": 30 },
                { "name": "Ampere law and magnetic field of a long solenoid", "minutes": 30 }
              ]
            },
            {
              "name": "Lorentz Force and Galvanometer",
              "description": "Motion of charges in magnetic fields, torque on a loop, and meters.",
              "minutes": 50,
              "weight": 1,
              "subtopics": [
                { "name": "Force between two parallel current-carrying conductors", "minutes": 25 },
                { "name": "Conversion of moving coil galvanometer to ammeter & voltmeter", "minutes": 25 }
              ]
            }
          ]
        },
        {
          "position": 4,
          "name": "Ray Optics and Optical Instruments",
          "topics": [
            {
              "name": "Reflection, Refraction and Total Internal Reflection",
              "description": "Spherical mirrors, critical angle, optical fibers, and prism dispersion.",
              "minutes": 60,
              "weight": 2,
              "subtopics": [
                { "name": "Total internal reflection and optical fiber applications", "minutes": 30 },
                { "name": "Refraction through a prism and angle of minimum deviation", "minutes": 30 }
              ]
            },
            {
              "name": "Lenses and Optical Instruments",
              "description": "Refraction at spherical surfaces, thin lenses, microscopes, and telescopes.",
              "minutes": 55,
              "weight": 2,
              "subtopics": [
                { "name": "Lens maker formula and combination of thin lenses", "minutes": 30 },
                { "name": "Magnifying power of compound microscope and telescope", "minutes": 25 }
              ]
            }
          ]
        }
      ]
    }
  ]'::jsonb;
begin
  for v_sub in
    select id as subject_id, institution_id
    from public.subjects
    where lower(trim(name)) = 'physics'
  loop
    select id into v_year_id
    from public.academic_years
    where institution_id = v_sub.institution_id
    order by starts_on desc nulls last, created_at desc
    limit 1;

    if v_year_id is null then
      continue;
    end if;

    for v_item in select value from jsonb_array_elements(v_curriculum) loop
      select id into v_class_id
      from public.classes
      where institution_id = v_sub.institution_id
        and lower(trim(name)) = lower(trim(v_item->>'className'))
      limit 1;

      if v_class_id is null then
        continue;
      end if;

      insert into public.syllabi(institution_id, academic_year_id, class_id, subject_id, name)
      values (
        v_sub.institution_id,
        v_year_id,
        v_class_id,
        v_sub.subject_id,
        'Physics Curriculum - ' || (v_item->>'className')
      )
      on conflict (academic_year_id, class_id, subject_id) do nothing;

      select id into v_syllabus_id
      from public.syllabi
      where academic_year_id = v_year_id
        and class_id = v_class_id
        and subject_id = v_sub.subject_id
      limit 1;

      if v_syllabus_id is null then
        continue;
      end if;

      for v_ch in select value from jsonb_array_elements(v_item->'chapters') loop
        insert into public.chapters(institution_id, syllabus_id, name, position)
        values (
          v_sub.institution_id,
          v_syllabus_id,
          v_ch->>'name',
          coalesce((v_ch->>'position')::int, 1)
        )
        on conflict (syllabus_id, name) do nothing;

        select id into v_chapter_id
        from public.chapters
        where syllabus_id = v_syllabus_id
          and name = (v_ch->>'name')
        limit 1;

        if v_chapter_id is null then
          continue;
        end if;

        for v_tp in select value from jsonb_array_elements(v_ch->'topics') loop
          insert into public.topics(institution_id, chapter_id, name, description, estimated_minutes, weight)
          values (
            v_sub.institution_id,
            v_chapter_id,
            v_tp->>'name',
            v_tp->>'description',
            coalesce((v_tp->>'minutes')::int, 45),
            coalesce((v_tp->>'weight')::numeric, 1)
          )
          on conflict (chapter_id, name) do nothing;

          select id into v_topic_id
          from public.topics
          where chapter_id = v_chapter_id
            and name = (v_tp->>'name')
          limit 1;

          if v_topic_id is null then
            continue;
          end if;

          for v_st in select value from jsonb_array_elements(v_tp->'subtopics') loop
            insert into public.subtopics(institution_id, topic_id, name, estimated_minutes, weight)
            values (
              v_sub.institution_id,
              v_topic_id,
              v_st->>'name',
              coalesce((v_st->>'minutes')::int, 15),
              1
            )
            on conflict (topic_id, name) do nothing;
          end loop;
        end loop;
      end loop;
    end loop;
  end loop;
end $$;

commit;
